/** Real Postgres: the script shows first, changes only what was confirmed, only from veg to non-veg, and writes it down. */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { makeAccount, prisma, uid } from './fixtures';

const web = path.resolve(__dirname, '../..');
const run = (...args: string[]) => {
  const r = spawnSync(path.join(web, 'node_modules/.bin/tsx'), ['scripts/fix-veg-marks.ts', ...args], { cwd: web, env: process.env, encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
};
afterAll(() => prisma.$disconnect());

it('previews, needs the right number, and corrects only wrong green marks', async () => {
  const { restaurant, branch } = await makeAccount();
  const category = async (name: string) => (await prisma.category.create({ data: { branchId: branch.id, name, slug: uid() } })).id;
  const [mains, chicken] = [await category('Mains'), await category('Chicken Starters')];
  const dish = (name: string, isVeg: boolean, categoryId = mains) => prisma.menuItem.create({ data: { branchId: branch.id, categoryId, name, slug: uid(), price: 100, isVeg } });
  const egg = await dish('Egg Noodles', true);
  const mutton = await dish('Mutton Soup', true);
  const mock = await dish('Fish Fry of Banana Flower', true); // really vegetarian: left out by hand
  const special = await dish('House Special', true, chicken);
  const red = await dish('Paneer Tikka', false); // never made veg
  const eggless = await dish('Eggless Cake', true);
  const marks = async () => Object.fromEntries((await prisma.menuItem.findMany({ where: { branchId: branch.id } })).map((d) => [d.id, d.isVeg]));
  const before = await marks();

  const preview = run('--skip', mock.id);
  expect(preview.out).toContain('will become non-veg: 2');
  for (const text of [egg.id, restaurant.name, 'Egg Noodles', 'stays veg, please look at these: 2', 'PREVIEW']) expect(preview.out).toContain(text);
  expect(preview.out).not.toContain('Eggless Cake');
  for (const bad of [['--apply'], ['--apply', '--expect', '2'], ['--apply', '--expect', '9', '--skip', mock.id], ['--aply'], ['--skip', 'nope']]) expect(run(...bad).code).toBe(1);
  expect(await marks()).toEqual(before);

  const done = run('--apply', '--expect', '2', '--skip', mock.id);
  expect(done).toMatchObject({ code: 0, out: expect.stringContaining('DONE: 2') });
  expect(await marks()).toEqual({ ...before, [egg.id]: false, [mutton.id]: false });
  expect(await prisma.auditLog.findMany({ where: { action: 'menu.veg_marks.fixed', restaurantId: restaurant.id } })).toMatchObject([{ before: { ids: [egg.id, mutton.id] }, after: { count: 2 } }]);
  expect(await prisma.menuSnapshot.count({ where: { branchId: branch.id } })).toBe(1);

  expect(run('--with-category').out).toContain('will become non-veg: 2'); // the special and the banana flower
  expect((await marks())[special.id] && (await marks())[eggless.id] && !(await marks())[red.id]).toBe(true);
});
