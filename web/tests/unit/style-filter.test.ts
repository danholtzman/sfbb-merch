import { describe, expect, it } from "vitest";
import { filterStyles, typesInUse } from "../../src/features/catalog/style-filter";

const style = (name: string, typeId: string, typeName: string, extra: { description?: string; productCode?: string; colors?: string[] } = {}) =>
 ({ name, typeId, typeName, description: extra.description ?? "", productCode: extra.productCode ?? "", colors: (extra.colors ?? []).map(name => ({ name })) });
const styles = [
 style("Classic tee", "tee", "T-shirt", { colors: ["Band blue", "White"], productCode: "G500" }),
 style("Concert hoodie", "hood", "Hoodie", { description: "Warm fleece" }),
 style("Youth tee", "tee", "T-shirt"),
 style("Enamel pin", "pin", "Pin"),
];

describe("filterStyles", () => {
 it("shows everything without a search or type", () => expect(filterStyles(styles, "  ", null)).toHaveLength(4));
 it("matches name, description, product code, type and color, ignoring case", () => {
  expect(filterStyles(styles, "HOODIE", null).map(s => s.name)).toEqual(["Concert hoodie"]);
  expect(filterStyles(styles, "fleece", null).map(s => s.name)).toEqual(["Concert hoodie"]);
  expect(filterStyles(styles, "g500", null).map(s => s.name)).toEqual(["Classic tee"]);
  expect(filterStyles(styles, "band blue", null).map(s => s.name)).toEqual(["Classic tee"]);
  expect(filterStyles(styles, "t-shirt", null)).toHaveLength(2);
 });
 it("needs every word to match, in any order", () => {
  expect(filterStyles(styles, "tee youth", null).map(s => s.name)).toEqual(["Youth tee"]);
  expect(filterStyles(styles, "youth hoodie", null)).toEqual([]);
 });
 it("combines the search with the type", () => {
  expect(filterStyles(styles, "", "tee")).toHaveLength(2);
  expect(filterStyles(styles, "classic", "tee").map(s => s.name)).toEqual(["Classic tee"]);
  expect(filterStyles(styles, "classic", "pin")).toEqual([]);
 });
});

describe("typesInUse", () => {
 it("counts the items of each type, in the types list order", () => {
  expect(typesInUse(styles, [{ id: "pin" }, { id: "tee" }, { id: "hood" }])).toEqual([
   { id: "pin", name: "Pin", count: 1 }, { id: "tee", name: "T-shirt", count: 2 }, { id: "hood", name: "Hoodie", count: 1 },
  ]);
 });
});
