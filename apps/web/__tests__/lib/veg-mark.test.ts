import { expect, it } from 'vitest';
import { MENU_TEMPLATES } from '@/lib/onboarding/menu-templates';
import { markOf, saysNonVeg } from '@/lib/veg-mark';
import { INDIAN_MENU_CATALOG } from '@/server/indian-menu-catalog';

it.each([
  'Chicken Dum Biryani', 'Mutton Bone Soup', 'Apollo Fish', 'Egg Noodles', 'Chicken65', 'CHICKEN-65', 'Eggs Benedict', 'Eggroll', 'Kodi Vepudu', 'Natukodi Pulusu', 'Royyala Fry',
  'Prawns Koliwada', 'Veg/Chicken Noodles', 'Veg-Chicken Roll', 'Veg or Egg Roll', 'Veg & Non-Veg Platter', 'Non Veg Thali', 'NonVeg Combo', 'Mixed Veg Chicken Soup', 'Fried Rice (Egg)',
  'Keema Samosa', 'Keema Matar', 'Mushroom Chicken', 'Soy Garlic Chicken', 'Veg Egg Fried Rice', 'Biryani without onion, chicken', 'Cake (Egg / Eggless)', 'Masala Omelette', 'Kingfish Fry',
  'Eggplant Chicken Curry', 'Boneless Biryani', 'Anda Bhurji', 'చికెన్ బిర్యానీ', 'గుడ్డు కూర', 'చేపల పులుసు', 'चिकन करी', 'अंडा करी',
])('%s is non-veg', (name) => expect(saysNonVeg(name)).toBe(true));

it.each([
  'Eggless Cake', 'Egg-free Mayo Sandwich', 'Egg Free Brownie', 'Mock Chicken Curry', 'Mock-Duck', 'Soya Chicken', 'Soya Keema', 'Soya Chaap', 'Veg Chicken 65', 'Pure Veg Mutton Curry', 'Veg Biryani',
  'Veg Keema Pav', 'Eggplant Fry', 'Egg Plant Curry', 'Hamburger Bun', 'Veg Hamburger', 'Plant-Based Chicken Nuggets', 'Paneer Steak', 'Goat Cheese Salad', 'Oyster Mushroom Fry', 'Turkey Berry Kuzhambu',
  'Cake without egg', 'Paneer Tikka', 'Gobi 65', 'Veggie Delight', 'Vegetable Hakka', 'Kingfisher Water', 'Shampoo', 'Champagne Grapes', 'Turkish Delight', 'Andhra Meals', 'Vegan Sausage', 'Masala Dosa', 'ఎగ్‌లెస్ కేక్', 'పనీర్ కర్రీ', '', null,
])('%s is not', (name) => expect(saysNonVeg(name)).toBe(false));

it('a silent name follows its category, unless the category has both kinds', () => {
  expect(saysNonVeg('Special Biryani', 'Chicken Biryani')).toBe(true);
  expect(saysNonVeg('Apollo', 'Sea Food & Fish')).toBe(true);
  expect(saysNonVeg('Paneer Tikka', 'Chicken Starters')).toBe(false);
  expect(saysNonVeg('Manchow', 'Veg & Non Veg Soups')).toBe(false);
  expect(saysNonVeg('Manchow', 'Soups')).toBe(false);
});

it('a given mark stays, and a name that says nothing leaves it open', () => {
  expect([markOf(true, 'Egg Roll'), markOf(undefined, 'Egg Roll'), markOf(null, 'Samosa')]).toEqual([true, false, null]);
});

it('agrees with every dish of our own lists', () => {
  const ours = [...INDIAN_MENU_CATALOG, ...MENU_TEMPLATES.flatMap((t) => t.items)];
  expect(ours.filter((d) => d.isVeg === saysNonVeg(d.name, d.category)).map((d) => `${d.category}: ${d.name}`)).toEqual([]);
});
