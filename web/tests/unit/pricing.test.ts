import { expect, it } from "vitest";
import { priceRange, sizePrice } from "../../src/domain/pricing";
it("uses a size's own price, or the item's default price", () => {
 expect(sizePrice({ unitPriceCents: 2500 }, { priceCents: 2800 })).toBe(2800);
 expect(sizePrice({ unitPriceCents: 2500 }, { priceCents: null })).toBe(2500);
 expect(sizePrice({ unitPriceCents: 2500 }, {})).toBe(2500);
 expect(sizePrice({ unitPriceCents: 2500 }, { priceCents: 0 })).toBe(0);
});
it("finds the price range across sizes", () => {
 expect(priceRange({ unitPriceCents: 2500, sizes: [{ priceCents: null }, { priceCents: 3000 }] })).toEqual({ min: 2500, max: 3000 });
 expect(priceRange({ unitPriceCents: 2500, sizes: [] })).toEqual({ min: 2500, max: 2500 });
});
