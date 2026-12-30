import { normalizedName } from "../../domain/schemas";
import type { ColorView, DesignView, ShopGroupView, StyleView } from "../../domain/types";

/** One color of one item, as a swatch on a shop card. */
export type Swatch<S> = { style: S; color: ColorView };
/** One card in the shop: a single item, or a group's items sharing one color selector. */
export type ShopCard<S> = { key: string; styles: S[]; swatches: Swatch<S>[] };

/**
 * A group's colors in shop order. Saved colors come first, in their saved order, then any the
 * group doesn't list yet, such as a color added to an item later. When items share a color name
 * only the first is shown, so saving a color picks which item supplies it. The rest are hidden.
 */
export function groupSwatches<S extends { colors: ColorView[] }>(styles: S[], colorIds: string[]): { shown: Swatch<S>[]; hidden: Swatch<S>[] } {
 const all = styles.flatMap(style => style.colors.map(color => ({ style, color })));
 const listed = colorIds.flatMap(id => all.find(s => s.color.id === id) ?? []);
 const names = new Set<string>(), shown: Swatch<S>[] = [], hidden: Swatch<S>[] = [];
 for (const swatch of [...listed, ...all.filter(s => !colorIds.includes(s.color.id))]) {
  const name = normalizedName(swatch.color.name);
  if (names.has(name)) hidden.push(swatch); else { names.add(name); shown.push(swatch); }
 }
 return { shown, hidden };
}

/** The shop's cards, in the order of the items given. A group takes the place of its first item. */
export function shopCards<S extends StyleView>(styles: S[], groups: ShopGroupView[] = []): ShopCard<S>[] {
 const groupOf = new Map(groups.flatMap(g => g.styleIds.map(id => [id, g] as const))), placed = new Set<string>();
 return styles.flatMap(style => {
  const group = style.hasColors ? groupOf.get(style.id) : undefined;
  if (!group) return [{ key: style.id, styles: [style], swatches: style.colors.map(color => ({ style, color })) }];
  if (placed.has(group.id)) return [];
  placed.add(group.id);
  const members = group.styleIds.flatMap(id => styles.find(s => s.id === id && s.hasColors) ?? []);
  return [{ key: group.id, styles: members, swatches: groupSwatches(members, group.colorIds).shown }];
 });
}

/** The same design on another item: linked to the same season design, or with the same name. */
export function matchingDesign(style: { designs: DesignView[] }, design: DesignView | null | undefined): DesignView | undefined {
 if (!design) return undefined;
 return style.designs.find(d => !!d.seasonDesignId && d.seasonDesignId === design.seasonDesignId) ?? style.designs.find(d => normalizedName(d.name) === normalizedName(design.name));
}
