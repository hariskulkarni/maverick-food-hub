import { describe, expect, it } from 'vitest';
import { parsePastedItems } from '@/lib/menu-paste';

const row = (name: string, price: string, isVeg: boolean | null = null, description = '') => ({ name, price, isVeg, description });

describe('parsePastedItems', () => {
  it('reads spreadsheet rows, and never guesses veg', () => {
    expect(parsePastedItems('Dal Fry\t₹1,180.50\tVeg\tYellow dal\r\nChicken 65\t220\tNon-Veg\n\nPaneer Roll\t90')).toEqual([
      row('Dal Fry', '1180.50', true, 'Yellow dal'), row('Chicken 65', '220', false), row('Paneer Roll', '90'),
    ]);
  });
  it('reads plain lines with the price at the end', () => {
    expect(parsePastedItems('Dal Fry - ₹180\nChicken 65, 220\nCurd rice Rs. 90/-\nWater')).toEqual([
      row('Dal Fry', '180'), row('Chicken 65', '220'), row('Curd rice', '90'), row('Water', ''),
    ]);
  });
});
