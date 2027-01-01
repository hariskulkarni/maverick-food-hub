import { expect, it } from 'vitest';
import { matchPhoto } from '@/lib/photo-match';

const dishes = ['Paneer Tikka', 'Paneer Tikka Masala', 'Dal Makhani', 'Chicken 65', 'Crème Brûlée', 'Tea', 'tea'].map((name, i) => ({ id: String(i), name }));
it.each([
  ['Paneer_Tikka.jpg', 'Paneer Tikka'], ['paneer tikka masala (1).PNG', 'Paneer Tikka Masala'], ['IMG_2041 dal-makhani final.webp', 'Dal Makhani'],
  ['chicken 65.jpg', 'Chicken 65'], ['creme brulee.jpg', 'Crème Brûlée'], ['IMG_2041.jpg', undefined], ['paneer.jpg', 'Paneer Tikka'], ['masala.jpg', undefined], ['tea.jpg', undefined], ['Butter Naan.jpg', undefined],
])('%s shows %s', (file, name) => expect(matchPhoto(file, dishes)?.dish.name).toBe(name));
it('is sure only when the whole name is there', () => {
  const sure = (file: string) => matchPhoto(file, dishes)?.sure;
  expect(['paneer tikka.jpg', 'IMG_2041 chicken 65 final.jpg', 'paneer.jpg', 'chicken.jpg'].map(sure)).toEqual([true, true, false, false]);
});
