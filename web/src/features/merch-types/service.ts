import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client";
import type { MerchTypeView, RequestContext } from "../../domain/types";
import { AppError } from "../../domain/errors";
import { db, withTransaction, assertVersionWrite, type DbTransaction } from "../../server/db";
import { idSchema, versionSchema, normalizedName } from "../../domain/schemas";
export const merchTypeSchema = z.strictObject({
 name: z.string().trim().min(1).max(40),
 supportsArtwork: z.boolean().default(true),
});
export const merchTypeOrderSchema = z.strictObject({ typeIds: z.array(idSchema).min(1).max(200) });
export type MerchTypeInput = z.input<typeof merchTypeSchema>;
export function parseMerchType<T>(schema: z.ZodType<T>, raw: unknown): T {
 const result = schema.safeParse(raw);
 if (!result.success) throw new AppError("INVALID_INPUT", 422, "Please check the merchandise type fields.", Object.fromEntries(result.error.issues.map(i => [i.path.join("."), i.message])));
 return result.data;
}
function admin(ctx: RequestContext) { if (ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator access is required."); }
const withCount = { _count: { select: { styles: true } } } as const;
type Loaded = { id: string; name: string; supportsArtwork: boolean; position: number; version: number; _count: { styles: number } };
function view(type: Loaded): MerchTypeView {
 return { id: type.id, name: type.name, supportsArtwork: type.supportsArtwork, position: type.position, version: type.version, styleCount: type._count.styles };
}
function data(input: z.output<typeof merchTypeSchema>) {
 return { name: input.name, normalizedName: normalizedName(input.name), supportsArtwork: input.supportsArtwork };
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
    assertVersionWrite((await tx.merchType.updateMany({ where: { id, version }, data: { ...data(input), version: { increment: 1 } } })).count);
    // The type name shows in each season's shop. Bump the seasons that use
    // this type so open shop pages reload it.
    await tx.season.updateMany({ where: { styles: { some: { typeId: id } } }, data: { version: { increment: 1 } } });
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
