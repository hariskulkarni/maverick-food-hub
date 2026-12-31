export type PastedItem = { name: string; price: string; isVeg: boolean | null; description: string };

/**
 * Items out of text copied from a spreadsheet or a message: one per line, as
 * "name, tab, price, tab, veg or non-veg, tab, description", or just "Dal Fry 180".
 * Veg stays null unless the text says so: guessing it would mislabel food.
 */
export function parsePastedItems(text: string): PastedItem[] {
  return text.split(/\r?\n/).filter((line) => line.trim()).map((line) => {
    const cells = line.split('\t').map((c) => c.trim());
    if (cells.length === 1) {
      const m = cells[0]!.match(/^(.*?\S)[\s,:=–-]*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:\/-)?$/i);
      return { name: m ? m[1]!.replace(/[\s,:=–-]+$/, '') : cells[0]!, price: m ? m[2]!.replace(/,/g, '') : '', isVeg: null, description: '' };
    }
    const veg = (cells[2] ?? '').toLowerCase().replace(/[^a-z]/g, '');
    return {
      name: cells[0]!,
      price: (cells[1] ?? '').replace(/[^\d.]/g, ''),
      isVeg: ['veg', 'vegetarian', 'yes', 'y', 'true'].includes(veg) ? true : ['nonveg', 'nonvegetarian', 'egg', 'no', 'n', 'false'].includes(veg) ? false : null,
      description: cells[3] ?? '',
    };
  });
}
