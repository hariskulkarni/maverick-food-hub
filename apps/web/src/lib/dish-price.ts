type Amount = { price: unknown };
type Priced = Amount & { variants?: Amount[]; modifierGroups?: { required: boolean; minSelect: number; options: { priceDelta: unknown }[] }[] };

/**
 * Can this dish be sold at a price? With sizes, the price of a size counts; without, its own price or an option the
 * customer must choose. `hasPriceWhere` in server/category-availability.ts is the same rule as a database filter.
 */
export const hasPrice = (d: Priced): boolean =>
  d.variants?.length
    ? d.variants.some((v) => Number(v.price) > 0)
    : Number(d.price) > 0 || !!d.modifierGroups?.some((g) => (g.required || g.minSelect > 0) && g.options.some((o) => Number(o.priceDelta) > 0));
