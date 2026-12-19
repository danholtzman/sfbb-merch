/**
 * Whether a merchandise type's items come in sizes and colors, and what sizes
 * are called. An item of a type without sizes or colors keeps one size and one
 * color that members never see or choose.
 */
export const HIDDEN_SIZE_LABEL = "One size";
export const HIDDEN_COLOR = { name: "Standard", hex: "#FFFFFF" } as const;
export const DEFAULT_SIZE_LABEL = "Size";
export const DEFAULT_SIZES = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];
export type TypeOptions = { hasSizes: boolean; sizeLabel: string; hasColors: boolean };
export function typeOptionsOf(type: { hasSizes: boolean; sizeLabel: string; hasColors: boolean }): TypeOptions {
 return { hasSizes: type.hasSizes, sizeLabel: type.sizeLabel.trim() || DEFAULT_SIZE_LABEL, hasColors: type.hasColors };
}
/** Splits "20 oz, 32 oz" into labels, dropping blanks and repeats (ignoring case). */
export function sizeList(text: string): string[] {
 const seen = new Set<string>(), out: string[] = [];
 for (const raw of text.split(",")) {
  const label = raw.normalize("NFKC").trim().replace(/\s+/g, " "), key = label.toLowerCase();
  if (label && !seen.has(key)) { seen.add(key); out.push(label); }
 }
 return out;
}
/** "Capacity" → "capacity", for sentences like "Select capacity". */
export const lowerLabel = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);
/** A short description of a type's settings, like "No artwork · Capacity · Colors". */
export function typeSummary(type: { supportsArtwork: boolean } & TypeOptions): string {
 return [type.supportsArtwork ? "Artwork" : "No artwork", type.hasSizes ? (type.sizeLabel === DEFAULT_SIZE_LABEL ? "Sizes" : type.sizeLabel) : "One size", type.hasColors ? "Colors" : "One version"].join(" · ");
}
/**
 * The color and size of an order line as members and admins read it, like
 * "Band blue / M". Order lines of items without colors or sizes store blank
 * names, so those parts are left out.
 */
export function variantText(line: { colorName: string; sizeLabel: string }): string {
 return [line.colorName, line.sizeLabel].filter(Boolean).join(" / ");
}
/** The color and size names an order line keeps: blank when the item's type hides them. */
export function lineNames(options: { hasSizes?: boolean; hasColors?: boolean }, color: { name: string }, size: { label: string }) {
 return { colorName: options.hasColors === false ? "" : color.name, sizeLabel: options.hasSizes === false ? "" : size.label };
}
