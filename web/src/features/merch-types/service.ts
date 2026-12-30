import { z } from "zod";
import type { PrismaClient, Prisma } from "../../generated/prisma/client";
import type { MerchTypeView, RequestContext } from "../../domain/types";
import { AppError } from "../../domain/errors";
import { db, withTransaction, assertVersionWrite, type DbTransaction } from "../../server/db";
import { centsSchema, idSchema, versionSchema, normalizedName } from "../../domain/schemas";
import { DEFAULT_SIZE_LABEL, DEFAULT_SIZES, sizeList } from "./options";
export const merchTypeSchema = z.strictObject({
 name: z.string().trim().min(1).max(40),
 supportsArtwork: z.boolean().default(true),
 hasSizes: z.boolean().default(true),
 sizeLabel: z.string().trim().max(30).default(DEFAULT_SIZE_LABEL),
 defaultSizes: z.array(z.string().trim().min(1).max(40)).max(100).default(DEFAULT_SIZES),
 hasColors: z.boolean().default(true),
 personalizationPriceCents: centsSchema.default(0),
});
export const merchTypeOrderSchema = z.strictObject({ typeIds: z.array(idSchema).min(1).max(200) });
export type MerchTypeInput = z.input<typeof merchTypeSchema>;
export function parseMerchType<T>(schema: z.ZodType<T>, raw: unknown): T {
 const result = schema.safeParse(raw);
 if (!result.success) throw new AppError("INVALID_INPUT", 422, "Please check the merchandise type fields.", Object.fromEntries(result.error.issues.map(i => [i.path.join("."), i.message])));
 return result.data;
}
function admin(ctx: RequestContext) { if (ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator access is required."); }
// Each item's size and color counts decide whether sizes or colors can be turned off.
const withCount = { _count: { select: { styles: true } }, styles: { select: { name: true, _count: { select: { sizes: true, colors: true } } }, orderBy: [{ name: "asc" }, { id: "asc" }] } } satisfies Prisma.MerchTypeInclude;
type Loaded = { id: string; name: string; supportsArtwork: boolean; hasSizes: boolean; sizeLabel: string; defaultSizes: string; hasColors: boolean; personalizationPriceCents: number; position: number; version: number; _count: { styles: number }; styles: Array<{ name: string; _count: { sizes: number; colors: number } }> };
function view(type: Loaded): MerchTypeView {
 return { id: type.id, name: type.name, supportsArtwork: type.supportsArtwork, hasSizes: type.hasSizes, sizeLabel: type.sizeLabel || DEFAULT_SIZE_LABEL, defaultSizes: sizeList(type.defaultSizes), hasColors: type.hasColors, personalizationPriceCents: type.personalizationPriceCents, position: type.position, version: type.version, styleCount: type._count.styles,
  multiSizeItem: type.styles.find(s => s._count.sizes > 1)?.name ?? null, multiColorItem: type.styles.find(s => s._count.colors > 1)?.name ?? null };
}
function data(input: z.output<typeof merchTypeSchema>) {
 const defaultSizes = sizeList(input.defaultSizes.join(","));
 if (input.hasSizes && !defaultSizes.length) throw new AppError("INVALID_INPUT", 422, "Give at least one starting size.", { defaultSizes: "Separate sizes with commas, such as 20 oz, 32 oz." });
 return { name: input.name, normalizedName: normalizedName(input.name), supportsArtwork: input.supportsArtwork, hasSizes: input.hasSizes, sizeLabel: input.sizeLabel || DEFAULT_SIZE_LABEL, defaultSizes: (defaultSizes.length ? defaultSizes : DEFAULT_SIZES).join(", "), hasColors: input.hasColors, personalizationPriceCents: input.personalizationPriceCents };
}
async function uniqueName(tx: DbTransaction, name: string, id?: string) {
 const clash = await tx.merchType.findFirst({ where: { normalizedName: normalizedName(name), ...(id ? { id: { not: id } } : {}) } });
 if (clash) throw new AppError("DUPLICATE_TYPE", 409, `A merchandise type named “${clash.name}” already exists.`, { name: "Choose a different name." });
}
async function current(tx: DbTransaction, id: string, version: number) {
 parseMerchType(idSchema, id); parseMerchType(versionSchema, version);
 const type = await tx.merchType.findUnique({ where: { id }, include: withCount });
 if (!type) throw new AppError("NOT_FOUND", 404, "Merchandise type not found.");
 assertVersionWrite(type.version === version ? 1 : 0); return type;
}
export function createMerchTypeService(client: PrismaClient = db) {
 return {
  async listTypes(ctx: RequestContext): Promise<MerchTypeView[]> {
   admin(ctx);
   return (await client.merchType.findMany({ orderBy: [{ position: "asc" }, { name: "asc" }, { id: "asc" }], include: withCount })).map(view);
  },
  async createType(ctx: RequestContext, raw: unknown): Promise<MerchTypeView> {
   admin(ctx); const input = parseMerchType(merchTypeSchema, raw);
   return withTransaction(async tx => {
    await uniqueName(tx, input.name);
    const last = await tx.merchType.aggregate({ _max: { position: true } });
    return view(await tx.merchType.create({ data: { ...data(input), position: (last._max.position ?? -1) + 1 }, include: withCount }));
   }, client);
  },
  async updateType(ctx: RequestContext, id: string, version: number, raw: unknown): Promise<MerchTypeView> {
   admin(ctx); const input = parseMerchType(merchTypeSchema, raw);
   return withTransaction(async tx => {
    const type = await current(tx, id, version); await uniqueName(tx, input.name, id);
    // Items and past orders of a type either all have artwork or none do.
    if (type._count.styles && type.supportsArtwork !== input.supportsArtwork) throw new AppError("TYPE_IN_USE", 409, `“${type.name}” is used by ${type._count.styles} merchandise item${type._count.styles === 1 ? "" : "s"}, so its artwork setting can't change.`, { supportsArtwork: "Delete or move that merchandise first." });
    // Sizes and colors can always be turned on, but only turned off when every
    // item has a single size or color, so no choice members made is hidden.
    const existing = view(type);
    if (type.hasSizes && !input.hasSizes && existing.multiSizeItem) throw new AppError("TYPE_IN_USE", 409, `${existing.multiSizeItem} has more than one ${type.sizeLabel.toLowerCase()}, so sizes can't be turned off. Remove its extra ${type.sizeLabel.toLowerCase()} options first.`, { hasSizes: "An item has more than one size." });
    if (type.hasColors && !input.hasColors && existing.multiColorItem) throw new AppError("TYPE_IN_USE", 409, `${existing.multiColorItem} has more than one color, so colors can't be turned off. Remove its extra colors first.`, { hasColors: "An item has more than one color." });
    const grouped = type.hasColors && !input.hasColors ? await tx.merchGroup.findFirst({ where: { items: { some: { style: { typeId: id } } } } }) : null;
    if (grouped) throw new AppError("TYPE_IN_USE", 409, `The group “${grouped.name}” lets members choose between its items by color, so colors can't be turned off. Ungroup it first.`, { hasColors: "A group uses this type's colors." });
    assertVersionWrite((await tx.merchType.updateMany({ where: { id, version }, data: { ...data(input), version: { increment: 1 } } })).count);
    // The type's name and personalization cost show in each season's shop. Bump the
    // seasons that offer its items, every-season ones included, so open bags are checked again.
    await tx.season.updateMany({ where: { OR: [{ styles: { some: { typeId: id } } }, { everySeasonStyles: { some: { style: { typeId: id } } } }] }, data: { version: { increment: 1 } } });
    return view(await tx.merchType.findUniqueOrThrow({ where: { id }, include: withCount }));
   }, client);
  },
  // Saves the order of every type. The shop shows its type tabs in this order.
  async reorderTypes(ctx: RequestContext, raw: unknown): Promise<MerchTypeView[]> {
   admin(ctx); const { typeIds } = parseMerchType(merchTypeOrderSchema, raw);
   return withTransaction(async tx => {
    const existing = await tx.merchType.findMany({ select: { id: true } });
    const known = new Set(existing.map(t => t.id));
    // Someone else may have added or deleted a type since this list loaded.
    if (new Set(typeIds).size !== typeIds.length || typeIds.length !== known.size || typeIds.some(id => !known.has(id))) throw new AppError("STALE_VERSION", 409, "The merchandise types changed since this list loaded. Reload and try again.");
    for (const [position, id] of typeIds.entries()) await tx.merchType.update({ where: { id }, data: { position, version: { increment: 1 } } });
    // Bump every season so open shop pages reload their tabs in the new order.
    await tx.season.updateMany({ where: { styles: { some: {} } }, data: { version: { increment: 1 } } });
    return (await tx.merchType.findMany({ orderBy: [{ position: "asc" }, { name: "asc" }, { id: "asc" }], include: withCount })).map(view);
   }, client);
  },
  async deleteType(ctx: RequestContext, id: string, version: number): Promise<void> {
   admin(ctx); return withTransaction(async tx => {
    const type = await current(tx, id, version);
    if (type._count.styles) throw new AppError("TYPE_IN_USE", 409, `“${type.name}” is used by ${type._count.styles} merchandise item${type._count.styles === 1 ? "" : "s"} in at least one season. Move or delete that merchandise first.`);
    if (await tx.merchType.count() <= 1) throw new AppError("LAST_TYPE", 409, "Keep at least one merchandise type.");
    assertVersionWrite((await tx.merchType.deleteMany({ where: { id, version } })).count);
   }, client);
  },
 };
}
