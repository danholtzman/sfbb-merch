/** A size's price: its own price when it has one, otherwise the item's default price. */
export function sizePrice(style: { unitPriceCents: number }, size: { priceCents?: number | null }): number {
  return size.priceCents ?? style.unitPriceCents;
}
/** The lowest and highest price across an item's sizes. With no sizes, both are the default price. */
export function priceRange(style: { unitPriceCents: number; sizes: Array<{ priceCents?: number | null }> }): { min: number; max: number } {
  const prices = style.sizes.length ? style.sizes.map(size => sizePrice(style, size)) : [style.unitPriceCents];
  return { min: Math.min(...prices), max: Math.max(...prices) };
}
