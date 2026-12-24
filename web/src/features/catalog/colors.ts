import { z } from "zod";
import { normalizedName, idSchema, centsSchema } from "../../domain/schemas";
import { AppError } from "../../domain/errors";
import { cutSchema, DEFAULT_MERCH_TYPE_ID, MAX_PERSONALIZATION_LENGTH, personalizationFieldsSchema } from "../merch-types/personalization";
export const colorSchema = z.strictObject({ id: idSchema.optional(), name: z.string().trim().min(1).max(40), hex: z.string().regex(/^#[0-9a-fA-F]{6}$/).transform(s => s.toUpperCase()) });
export const colorsSchema = z.array(colorSchema).min(1).max(100);
/** One size of an item. A null price uses the item's default price. */
export const sizeSchema = z.strictObject({ id: idSchema.optional(), label: z.string().trim().min(1).max(40), priceCents: centsSchema.nullable() });
export const sizesSchema = z.array(sizeSchema).min(1, "Keep at least one size.").max(100);
export type SizeInput = z.input<typeof sizeSchema>;
export const manufacturerUrlSchema = z.string().trim().max(2048).refine(value => { if (!value) return true; try { return ["https:", "http:"].includes(new URL(value).protocol); } catch { return false; } }, "Enter a valid HTTP or HTTPS URL.");
export const productCodeSchema = z.string().trim().max(60);
export const styleDetailsSchema = z.strictObject({ name: z.string().trim().min(1).max(60).optional(), description: z.string().trim().max(160), manufacturerUrl: manufacturerUrlSchema, productCode: productCodeSchema.optional(), typeId: idSchema.optional(), cut: cutSchema.optional(), personalizable: z.boolean().optional(), personalizationLabel: z.string().trim().max(40).optional(), personalizationMaxLength: z.number().int().min(1).max(MAX_PERSONALIZATION_LENGTH).optional(), personalizationRequired: z.boolean().optional(), personalizationPriceCents: centsSchema.nullable().optional() });
/** One design of an item: a name members choose by, and front/back artwork from the gallery. */
/** One color's artwork swaps, replacing any it had. Each artwork is swapped at most once per color. */
export const artworkSwapsSchema = z.strictObject({ colorId: idSchema, swaps: z.array(z.strictObject({ fromArtworkId: idSchema, toArtworkId: idSchema })).max(50) });
export type ArtworkSwapsInput = z.infer<typeof artworkSwapsSchema>;
export const designInputSchema = z.strictObject({ name: z.string().trim().min(1).max(60), frontArtworkId: idSchema.nullable(), backArtworkId: idSchema.nullable() });
export type DesignInput = z.output<typeof designInputSchema>;
export const createStyleSchema = z.strictObject({ name: z.string().trim().min(1).max(60), description: z.string().trim().max(160), manufacturerUrl: manufacturerUrlSchema.default(""), productCode: productCodeSchema.default(""), unitPriceCents: centsSchema, typeId: idSchema.default(DEFAULT_MERCH_TYPE_ID), cut: cutSchema.default("classic"), colors: z.array(colorSchema.omit({ id: true })).min(1).max(100), sizes: z.array(z.union([z.string().trim().min(1).max(40), sizeSchema.omit({ id: true })])).min(1).max(100), templateStyleId: idSchema.optional(), designs: z.array(designInputSchema).max(100).optional(), seasonDesignIds: z.array(idSchema).max(100).optional(), everySeason: z.boolean().default(false), blankPhotos: z.array(z.strictObject({ colorPosition: z.number().int().min(0).max(99), side: z.enum(["front", "back"]), assetId: idSchema })).max(200).default([]) }).extend(personalizationFieldsSchema.shape);
export type CreateStyleInput = z.input<typeof createStyleSchema>;
export type ColorInput = z.input<typeof colorSchema>;
export function parseCatalog<T>(schema: z.ZodType<T>, raw: unknown): T {
 const result = schema.safeParse(raw);
 if (!result.success) throw new AppError("INVALID_INPUT", 422, "Please check the merchandise fields.", Object.fromEntries(result.error.issues.map(i => [i.path.join("."), i.message])));
 return result.data;
}
export function validateColorNames(colors: ColorInput[]) {
 const names = new Set<string>(), ids = new Set<string>();
 for (const c of colors) {
  const normalized = normalizedName(c.name);
  if (names.has(normalized)) throw new AppError("INVALID_INPUT", 422, "Color names must be unique, ignoring case and extra spaces.");
  if (c.id && ids.has(c.id)) throw new AppError("INVALID_INPUT", 422, "Each color may appear only once.");
  names.add(normalized); if (c.id) ids.add(c.id);
 }
}
/** Sizes given as a label alone, or as a label and its own price (null uses the default price). */
export type NewSize = string | { label: string; priceCents: number | null };
/** Drops repeated labels (ignoring case and spaces), keeping the first. A label alone has no own price yet. */
export function uniqueSizes(sizes: NewSize[]): Array<{ label: string; priceCents?: number | null }> {
 const seen = new Set<string>();
 return sizes.map(size => typeof size === "string" ? { label: size } : size).filter(size => { const key = normalizedName(size.label); if (seen.has(key)) return false; seen.add(key); return true; });
}
export function validateSizeLabels(sizes: SizeInput[]) {
 const labels = new Set<string>(), ids = new Set<string>();
 for (const size of sizes) {
  const normalized = normalizedName(size.label);
  if (labels.has(normalized)) throw new AppError("INVALID_INPUT", 422, "Size names must be unique, ignoring case and extra spaces.");
  if (size.id && ids.has(size.id)) throw new AppError("INVALID_INPUT", 422, "Each size may appear only once.");
  labels.add(normalized); if (size.id) ids.add(size.id);
 }
}
