/**
 * Clean start before go-live: removes ALL orders, customers and riders. Restaurants, menus, settings, payment
 * connections, staff, training and the audit log stay. What happens to each table: src/server/clean-start.ts.
 * Changes nothing without --apply, except one audit log row with the counts. There is no undo.
 *
 *   cd /opt/restaurant-manager && bash scripts/server-ops.sh clean-start-preview
 *   bash scripts/server-ops.sh clean-start-apply 123      # 123 = "expect" from the preview; makes the backup first
 *   --keep-paid-records     orders really paid through Razorpay stay, without the person's details (give it to both)
 *   --include-recent-paid   also when an active order was paid online in the last 24 hours and not refunded
 *
 * Through GitHub (public logs) only as Server ops: it shows the lines that start with "clean-start:", without numbers.
 * A database error can quote names, so it must never get that prefix.
 */
import { prisma } from '../src/server/db';
import { applyCleanStart, previewCleanStart } from '../src/server/clean-start';

const say = (line: string) => console.log(`clean-start: ${line}`);

async function main() {
  const args = process.argv.slice(2);
  const known = ['--apply', '--expect', '--keep-paid-records', '--include-recent-paid'];
  const unknown = args.filter((a, i) => !known.includes(a) && args[i - 1] !== '--expect');
  if (unknown.length) throw new Error(`Unknown option: ${unknown.join(' ')}`);
  const keepPaidRecords = args.includes('--keep-paid-records');

  if (!args.includes('--apply')) {
    console.log(JSON.stringify(await previewCleanStart({ keepPaidRecords }), null, 2));
    return say('PREVIEW: nothing was changed. The numbers are in the audit log as golive.clean.preview.');
  }
  const expect = args.includes('--expect') ? args[args.indexOf('--expect') + 1] ?? '' : '';
  if (!/^\d+$/.test(expect)) throw new Error('Add --expect with the number from the preview. Nothing was changed.');
  if (!process.env.BACKUP_DIR) throw new Error('BACKUP_DIR is not set: run this through scripts/server-ops.sh. Nothing was changed.');
  if (process.env.ALLOW_CUSTOMER_SELF_SIGNUP === 'false') throw new Error('Customer signup is closed, so nobody could register again. Open it first. Nothing was changed.');
  const r = await applyCleanStart({ expect: Number(expect), keepPaidRecords, includeRecentPaid: args.includes('--include-recent-paid'), listDir: process.env.BACKUP_DIR });
  say(`DONE: ${r.orders} orders, ${r.customers} customers, ${r.riders} riders and ${r.files} files removed.`);
  say(r.list ? 'The list of paid orders is in the backup folder.' : 'There were no online payments to list.');
  if (r.filesLeft) throw new Error(`${r.filesLeft} files could not be deleted. The data is removed.`);
}

main()
  .catch((e: Error) => {
    process.exitCode = 1;
    if (e.constructor === Error) return say(`STOPPED: ${e.message}`);
    console.error(e.message);
    say('STOPPED by an unexpected error. See clean-start.log in the backup folder on the server.');
  })
  .finally(() => prisma.$disconnect());
