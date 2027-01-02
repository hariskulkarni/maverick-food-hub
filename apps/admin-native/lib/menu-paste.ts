export type PastedItem = { name: string; price: string; isVeg: boolean | null; description: string };

/** A price as people type it ("₹1,250.00", "Rs. 90/-", "౧౮౦") as a plain number, or '' when it cannot be read for certain ("120/200", "1.250,00"). */
export function cleanPrice(text: string): string {
  const t = text.trim()
    .replace(/[\u0966-\u096f\u0c66-\u0c6f]/g, (d) => String((d.charCodeAt(0) & 15) - 6)) // Hindi and Telugu digits
    .replace(/^([+-]?)\s*(?:₹|rs\.?|inr)\s*/i, '$1')
    .replace(/\s*(?:\/[-=]|₹|rs\.?|inr)$/i, '');
  return /^[+-]?(\d+|\d{1,3}(,\d{2,3})*,\d{3}|(?=\.\d))(\.\d*)?$/.test(t) ? t.replace(/[+,]/g, '') : '';
}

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
      return { name: m ? m[1]!.replace(/[\s,:=–-]+$/, '') : cells[0]!, price: m ? cleanPrice(m[2]!) : '', isVeg: null, description: '' };
    }
    const veg = (cells[2] ?? '').toLowerCase().replace(/[^a-z]/g, '');
    return {
      name: cells[0]!,
      price: cleanPrice(cells[1] ?? ''),
      isVeg: ['veg', 'vegetarian', 'yes', 'y', 'true'].includes(veg) ? true : ['nonveg', 'nonvegetarian', 'egg', 'no', 'n', 'false'].includes(veg) ? false : null,
      description: cells[3] ?? '',
    };
  });
}
