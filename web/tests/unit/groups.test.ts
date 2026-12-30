import { describe, expect, it } from "vitest";
import { groupSwatches, matchingDesign, shopCards } from "../../src/features/catalog/groups";
import type { StyleView } from "../../src/domain/types";
const item = (id: string, colors: string[], extra: Partial<StyleView> = {}) => ({ id, name: `Tee ${id}`, hasColors: true, colors: colors.map((name, position) => ({ id: `${id}-${name}`, name, hex: "#000000", position })), designs: [], ...extra }) as unknown as StyleView;
const a = item("a", ["Blue", "Green", "Black"]), b = item("b", ["Red", " black "]), hoodie = item("h", ["Navy"]);
const names = (list: Array<{ style: StyleView; color: { name: string } }>) => list.map(s => `${s.style.id}:${s.color.name.trim()}`);
describe("groupSwatches", () => {
 it("follows the saved order, and the saved color picks the item for a shared name", () => {
  const { shown, hidden } = groupSwatches([a, b], ["b-Red", "b- black ", "a-Blue", "a-Green"]);
  expect(names(shown)).toEqual(["b:Red", "b:black", "a:Blue", "a:Green"]); expect(names(hidden)).toEqual(["a:Black"]);
 });
 it("adds colors the group doesn't list yet at the end, and ignores colors that are gone", () => {
  expect(names(groupSwatches([a, b], ["gone", "b-Red"]).shown)).toEqual(["b:Red", "a:Blue", "a:Green", "a:Black"]);
 });
 it("falls back to the other item's color when the chosen item isn't offered", () => {
  expect(names(groupSwatches([a], ["b-Red", "b- black ", "a-Blue"]).shown)).toEqual(["a:Blue", "a:Green", "a:Black"]);
 });
});
describe("shopCards", () => {
 it("puts a group in the place of its first item and leaves other items alone", () => {
  const cards = shopCards([hoodie, b, a], [{ id: "g", styleIds: ["a", "b"], colorIds: ["a-Blue", "b-Red"] }]);
  expect(cards.map(c => [c.key, c.styles.map(s => s.id)])).toEqual([["h", ["h"]], ["g", ["a", "b"]]]);
  expect(names(cards[1].swatches)).toEqual(["a:Blue", "b:Red", "a:Green", "a:Black"]);
 });
 it("shows one card per item without groups, as in a catalog saved before groups", () => expect(shopCards([a, b]).map(c => c.key)).toEqual(["a", "b"]));
});
describe("matchingDesign", () => {
 const design = (id: string, name: string, seasonDesignId: string | null = null) => ({ id, name, seasonDesignId }) as StyleView["designs"][number];
 it("matches the season design first, then the name", () => {
  const style = { designs: [design("1", "Crest"), design("2", "Renamed", "sd")] };
  expect(matchingDesign(style, design("x", "Crest", "sd"))?.id).toBe("2"); expect(matchingDesign(style, design("x", " crest "))?.id).toBe("1"); expect(matchingDesign(style, design("x", "Other"))).toBeUndefined();
 });
});
