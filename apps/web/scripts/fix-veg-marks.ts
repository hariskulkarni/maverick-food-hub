/**
 * Dishes with the green vegetarian mark whose name says meat, fish or egg: makes them non-veg. Never the other way round.
 * Changes nothing without --apply. Each restaurant can undo it under Menu > History and undo.
 *
 *   cd /opt/restaurant-manager/apps/web
 *   npx tsx scripts/fix-veg-marks.ts                      # preview: every dish with its id and restaurant
 *   npx tsx scripts/fix-veg-marks.ts --apply --expect 12  # 12 = "will become non-veg" from the preview
 *   --with-category    also dishes where only the category says it ("Special" in "Chicken Starters")
 *   --skip id,id       leave these dishes alone, they really are vegetarian
 *
 * Use the same --with-category and --skip for the preview and for --apply.
 */
import { prisma } from '../src/server/db';
import { audit } from '../src/server/audit';
import { findWrongVegMarks, makeNonVeg, type WrongMark } from '../src/server/veg-marks';

async function main() {
  const args = process.argv.slice(2);
  const valued = ['--expect', '--skip'];
  const unknown = args.filter((a, i) => !['--apply', '--with-category', ...valued].includes(a) && !valued.includes(args[i - 1]!));
  if (unknown.length) throw new Error(`Unknown option: ${unknown.join(' ')}`);
  const valueOf = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const skip = (valueOf('--skip') ?? '').split(',').filter(Boolean);

  const found = await findWrongVegMarks();
  const notFound = skip.filter((id) => !found.some((d) => d.id === id));
  if (notFound.length) throw new Error(`--skip: not in the list: ${notFound.join(', ')}. Nothing was changed.`);
  const fix = found.filter((d) => !skip.includes(d.id) && (d.byName || args.includes('--with-category')));
  const show = (title: string, list: WrongMark[]) => {
    console.log(`\n${title}: ${list.length}`);
    for (const d of list) console.log(`  ${d.id}  ${d.restaurant}  |  ${d.category}  |  ${d.name}`);
  };
  show('will become non-veg', fix);
  show('stays veg, please look at these', found.filter((d) => !fix.includes(d)));
  if (!args.includes('--apply')) return console.log('\nPREVIEW: nothing was changed.');

  if (valueOf('--expect') !== String(fix.length)) throw new Error(`Add --expect ${fix.length} to confirm the number. Nothing was changed.`);
  if (fix.length === 0) return console.log('\nNothing to do.');
  const count = await makeNonVeg(fix);
  for (const restaurantId of new Set(fix.map((d) => d.restaurantId))) {
    const ids = fix.filter((d) => d.restaurantId === restaurantId).map((d) => d.id);
    await audit('menu.veg_marks.fixed', { restaurantId, entityType: 'MenuItem', before: { isVeg: true, ids }, after: { isVeg: false, count: ids.length } });
  }
  console.log(`\nDONE: ${count} dishes are now non-veg.`);
}

main()
  .catch((e) => { console.error((e as Error).message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
