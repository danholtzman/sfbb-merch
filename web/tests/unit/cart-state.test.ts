import { expect, it } from "vitest";
import { cartReducer, restoreCart, type CartState, type BagLine } from "../../src/features/orders/cart-state";
import type { ShopData, MemberOrder } from "../../src/features/orders/member-data";
const line: BagLine = { key: "one", styleId: "style", designId: "set", colorId: "blue", sizeId: "large", quantity: 1, unitPriceCents: 2500, styleName: "Tee", designName: "Pair", colorName: "Blue", colorHex: "#1247ED", sizeLabel: "L", personalization: "" };
const state: CartState = { seasonId: "season", preview: false, lines: [], editing: null };
it("merges current variants but keeps historical snapshots separate, and rejects fractional quantities", () => {
 let bag = cartReducer(state, { type: "ADD", line }); bag = cartReducer(bag, { type: "ADD", line: { ...line, key: "two", quantity: 2 } }); expect(bag.lines).toHaveLength(1); expect(bag.lines[0].quantity).toBe(3);
 bag = cartReducer(bag, { type: "ADD", line: { ...line, key: "three", colorHex: "#000000" } }); expect(bag.lines).toHaveLength(2);
 expect(() => cartReducer(bag, { type: "SET_QUANTITY", key: "one", quantity: 1.5 })).toThrow();
 expect(cartReducer(bag, { type: "REMOVE", key: "one" }).lines).toHaveLength(1);
});
it("revalidates current prices/removes unavailable unsent variants without deleting unchanged historical lines", () => {
 const catalog = { season: { id: "season" }, preview: false, styles: [{ id: "style", name: "Tee", unitPriceCents: 3200, colors: [{ id: "blue", name: "New", hex: "#000000" }], sizes: [{ id: "large", label: "L" }], supportsArtwork: true, designs: [] }] } as unknown as ShopData;
 const bag = { ...state, lines: [line, { ...line, key: "original", originalLineId: "original" }] };
 const refreshed = cartReducer(bag, { type: "REMOVE_UNAVAILABLE", catalog }); expect(refreshed.lines).toHaveLength(1); expect(refreshed.lines[0]).toMatchObject({ originalLineId: "original", unitPriceCents: 2500, colorHex: "#1247ED" });
 catalog.styles[0].designs = [{ id: "set", styleId: "style", name: "Pair", frontArtworkId: null, backArtworkId: null, frontAssetId: null, backAssetId: null, position: 0, version: 1 }];
 expect(cartReducer({ ...state, lines: [line] }, { type: "REMOVE_UNAVAILABLE", catalog }).lines[0]).toMatchObject({ unitPriceCents: 3200, colorName: "New", colorHex: "#000000" });
});
it("keeps merchandise without artwork only when the line has no artwork set", () => {
 const catalog = { season: { id: "season" }, preview: false, styles: [{ id: "style", name: "Bottle", unitPriceCents: 1500, colors: [{ id: "blue", name: "Blue", hex: "#1247ED" }], sizes: [{ id: "large", label: "One size" }], supportsArtwork: false, designs: [] }] } as unknown as ShopData;
 const plain = { ...line, designId: null, designName: "" };
 expect(cartReducer({ ...state, lines: [plain] }, { type: "REMOVE_UNAVAILABLE", catalog }).lines[0]).toMatchObject({ designId: null, designName: "", styleName: "Bottle", unitPriceCents: 1500 });
 expect(cartReducer({ ...state, lines: [line] }, { type: "REMOVE_UNAVAILABLE", catalog }).lines).toEqual([]);
 expect(restoreCart(JSON.stringify({ sessionId: "s", state: { ...state, lines: [plain] } }), "s")?.lines[0].designId).toBeNull();
});
it("restores only the verified session's validated bag and clears edit state on season switch", () => {
 const serialized = JSON.stringify({ sessionId: "session-a", state: { ...state, lines: [line] } });
 expect(restoreCart(serialized, "session-b")).toBeNull(); expect(restoreCart(serialized, "session-a")?.lines).toHaveLength(1);
 expect(restoreCart("{bad", "session-a")).toBeNull(); expect(restoreCart(JSON.stringify({ sessionId: "session-a", state: { ...state, lines: [{ ...line, quantity: -1 }] } }), "session-a")).toBeNull();
 const editing = { seasonId: "season", lines: [{ ...line, id: "original" }] } as unknown as MemberOrder;
 const loaded = cartReducer(state, { type: "LOAD_ORDER", order: editing }); expect(loaded.lines[0].originalLineId).toBe("original");
 expect(cartReducer(loaded, { type: "CLEAR", seasonId: "next", preview: true })).toMatchObject({ seasonId: "next", preview: true, editing: null, lines: [] });
});
it("rejects bags beyond the server line limit and unsafe repriced totals", () => {
 const full = { ...state, lines: Array.from({ length: 100 }, (_, i) => ({ ...line, key: String(i), sizeId: String(i) })) };
 expect(() => cartReducer(full, { type: "ADD", line: { ...line, sizeId: "extra" } })).toThrow();
 const expensive = { season: { id: "season" }, preview: false, styles: [{ id: "style", name: "Tee", unitPriceCents: 2147483647, colors: [{ id: "blue", name: "Blue", hex: "#1247ED" }], sizes: [{ id: "large", label: "L" }], supportsArtwork: true, designs: [{ id: "set", styleId: "style", name: "Pair", frontArtworkId: null, backArtworkId: null, frontAssetId: null, backAssetId: null, position: 0, version: 1 }] }] } as unknown as ShopData;
 expect(() => cartReducer({ ...state, lines: [{ ...line, quantity: 2147483647, unitPriceCents: 0 }] }, { type: "REMOVE_UNAVAILABLE", catalog: expensive })).toThrow();
});
it("keeps different personalization on separate bag lines and drops text the catalog no longer allows", () => {
 let bag = cartReducer(state, { type: "ADD", line: { ...line, personalization: "Alex" } });
 bag = cartReducer(bag, { type: "ADD", line: { ...line, key: "two", personalization: " Alex " } });
 bag = cartReducer(bag, { type: "ADD", line: { ...line, key: "three", personalization: "Sam" } });
 expect(bag.lines.map(l => [l.personalization, l.quantity])).toEqual([["Alex", 2], ["Sam", 1]]);
 const style = { id: "style", seasonId: "season", everySeason: false, name: "Tee", description: "", manufacturerUrl: "", unitPriceCents: 2500, cut: "classic" as const, typeId: "type", typeName: "Jacket", hasSizes: true, sizeLabel: "Size", hasColors: true, version: 1, colors: [{ id: "blue", name: "Blue", hex: "#1247ED", position: 0 }], sizes: [{ id: "large", label: "L", position: 0 }], supportsArtwork: true, designs: [{ id: "set", styleId: "style", name: "Pair", frontArtworkId: null, backArtworkId: null, frontAssetId: null, backAssetId: null, position: 0, version: 1 }] };
 const catalog = (rule: { label: string; maxLength: number; required: boolean; priceCents?: number } | null): ShopData => ({ season: { id: "season", name: "S", opensOn: "2026-10-01", closesOn: "2026-10-31", announcement: "", lifecycle: "PUBLISHED", version: 1 }, styles: [{ ...style, personalization: rule && { priceCents: 0, ownPriceCents: null, ...rule } }], open: true, preview: false, status: "Open", confirmationEmailsEnabled: false });
 expect(cartReducer(bag, { type: "REMOVE_UNAVAILABLE", catalog: catalog({ label: "Name", maxLength: 4, required: false }) }).lines.map(l => l.personalization)).toEqual(["Alex", "Sam"]);
 expect(cartReducer(bag, { type: "REMOVE_UNAVAILABLE", catalog: catalog({ label: "Name", maxLength: 3, required: false }) }).lines.map(l => l.personalization)).toEqual(["Sam"]);
 expect(cartReducer(bag, { type: "REMOVE_UNAVAILABLE", catalog: catalog(null) }).lines).toEqual([]);
 // A changed personalization cost reprices only the lines with text.
 bag = cartReducer(bag, { type: "ADD", line: { ...line, key: "four" } });
 expect(cartReducer(bag, { type: "REMOVE_UNAVAILABLE", catalog: catalog({ label: "Name", maxLength: 4, required: false, priceCents: 1000 }) }).lines.map(l => [l.personalization, l.unitPriceCents])).toEqual([["Alex", 3500], ["Sam", 3500], ["", 2500]]);
});
