/** A size's price: its own price when it has one, otherwise the item's default price. */
export function sizePrice(style: { unitPriceCents: number }, size: { priceCents?: number | null }): number {
  return size.priceCents ?? style.unitPriceCents;
}
/** What one unit costs: the size's price, plus the personalization cost when the line has text. */
export function linePrice(style: { unitPriceCents: number; personalization: { priceCents: number } | null }, size: { priceCents?: number | null }, text: string | undefined): number {
  return sizePrice(style, size) + (text?.trim() ? style.personalization?.priceCents ?? 0 : 0);
}
/** The lowest and highest price across an item's sizes. With no sizes, both are the default price. */
export function priceRange(style: { unitPriceCents: number; sizes: Array<{ priceCents?: number | null }> }): { min: number; max: number } {
  const prices = style.sizes.length ? style.sizes.map(size => sizePrice(style, size)) : [style.unitPriceCents];
  return { min: Math.min(...prices), max: Math.max(...prices) };
}
