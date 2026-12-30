/**
 * Removes every customer account, so that customers register again as new. Staff, riders and restaurants stay.
 * Changes nothing without --apply. Run a backup first; there is no undo.
 *
 *   cd /opt/restaurant-manager/apps/web
 *   npx tsx scripts/remove-customers.ts                       # preview
 *   npx tsx scripts/remove-customers.ts --apply --expect 123  # 123 = "will be removed" from the preview
 *   --include-wallet   also those with money in the wallet; that money is gone
 *
 * Prints numbers only. Through GitHub (public logs) only as Server ops > customers-remove, which hides them.
 */
import { prisma } from '../src/server/db';
import { audit } from '../src/server/audit';
import { previewCustomerRemoval, removeCustomers } from '../src/server/remove-customers';

async function main() {
  const args = process.argv.slice(2);
  const known = ['--apply', '--include-wallet', '--expect'];
  const unknown = args.filter((a, i) => !known.includes(a) && args[i - 1] !== '--expect');
  if (unknown.length) throw new Error(`Unknown option: ${unknown.join(' ')}`);
  const wallet = args.includes('--include-wallet');

  const p = await previewCustomerRemoval(wallet);
  console.log(`customer accounts:                ${p.total}`);
  console.log(`will be removed:                  ${p.remove}`);
  console.log(`  of them with orders or bookings: ${p.withHistory} (records stay, name, phone, email and addresses go)`);
  for (const [why, n] of Object.entries(p.stay)) console.log(`stays, ${why}: ${n}`);
  console.log(`money in all customer wallets:    Rs ${p.walletTotal.toFixed(2)}`);
  if (process.env.ALLOW_CUSTOMER_SELF_SIGNUP === 'false') console.log('WARNING: customer signup is CLOSED, so nobody could register again. Open it first.');
  if (!args.includes('--apply')) return console.log('\nPREVIEW: nothing was changed.');

  if (process.env.ALLOW_CUSTOMER_SELF_SIGNUP === 'false') throw new Error('Customer signup is closed. Nothing was changed.');
  if (args[args.indexOf('--expect') + 1] !== String(p.remove) || !args.includes('--expect')) throw new Error(`Add --expect ${p.remove} to confirm the number. Nothing was changed.`);
  const r = await removeCustomers(wallet);
  await audit('customers.removed', { entityType: 'User', after: r });
  console.log(`\nDONE: ${r.deleted} deleted, ${r.erased} emptied, ${r.left} left alone because something changed meanwhile, ${r.failed} failed.`);
  if (r.failed) process.exitCode = 1;
}

main()
  .catch((e) => { console.error((e as Error).message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
