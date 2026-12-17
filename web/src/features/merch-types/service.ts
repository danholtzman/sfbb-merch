import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client";
import type { MerchTypeView, RequestContext } from "../../domain/types";
import { AppError } from "../../domain/errors";
import { db, withTransaction, assertVersionWrite, type DbTransaction } from "../../server/db";
import { idSchema, versionSchema, normalizedName } from "../../domain/schemas";
import { MAX_PERSONALIZATION_LENGTH } from "./personalization";
export const merchTypeSchema = z.strictObject({
 name: z.string().trim().min(1).max(40),
 personalizable: z.boolean(),
 personalizationLabel: z.string().trim().max(40).default(""),
 personalizationMaxLength: z.number().int().min(1).max(MAX_PERSONALIZATION_LENGTH).default(30),
 personalizationRequired: z.boolean().default(false),
});
export type MerchTypeInput = z.input<typeof merchTypeSchema>;
export function parseMerchType<T>(schema: z.ZodType<T>, raw: unknown): T {
 const result = schema.safeParse(raw);
 if (!result.success) throw new AppError("INVALID_INPUT", 422, "Please check the merchandise type fields.", Object.fromEntries(result.error.issues.map(i => [i.path.join("."), i.message])));
 return result.data;
}
function admin(ctx: RequestContext) { if (ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator access is required."); }
const withCount = { _count: { select: { styles: true } } } as const;
type Loaded = { id: string; name: string; personalizable: boolean; personalizationLabel: string; personalizationMaxLength: number; personalizationRequired: boolean; position: number; version: number; _count: { styles: number } };
function view(type: Loaded): MerchTypeView {
 return { id: type.id, name: type.name, personalizable: type.personalizable, personalizationLabel: type.personalizationLabel, personalizationMaxLength: type.personalizationMaxLength, personalizationRequired: type.personalizationRequired, position: type.position, version: type.version, styleCount: type._count.styles };
}
function data(input: z.output<typeof merchTypeSchema>) {
 // A type without personalization keeps no stale settings.
 return { name: input.name, normalizedName: normalizedName(input.name), personalizable: input.personalizable, personalizationLabel: input.personalizable ? input.personalizationLabel : "", personalizationMaxLength: input.personalizable ? input.personalizationMaxLength : 30, personalizationRequired: input.personalizable && input.personalizationRequired };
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
    await current(tx, id, version); await uniqueName(tx, input.name, id);
    assertVersionWrite((await tx.merchType.updateMany({ where: { id, version }, data: { ...data(input), version: { increment: 1 } } })).count);
    // Personalization rules are part of each season's catalog. Bump the
    // seasons that use this type so open bags are checked again at checkout.
    await tx.season.updateMany({ where: { styles: { some: { typeId: id } } }, data: { version: { increment: 1 } } });
    return view(await tx.merchType.findUniqueOrThrow({ where: { id }, include: withCount }));
   }, client);
  },
  async deleteType(ctx: RequestContext, id: string, version: number): Promise<void> {
   admin(ctx); return withTransaction(async tx => {
    const type = await current(tx, id, version);
    if (type._count.styles) throw new AppError("TYPE_IN_USE", 409, `“${type.name}” is used by ${type._count.styles} style${type._count.styles === 1 ? "" : "s"} in at least one season. Move or delete those styles first.`);
    if (await tx.merchType.count() <= 1) throw new AppError("LAST_TYPE", 409, "Keep at least one merchandise type.");
    assertVersionWrite((await tx.merchType.deleteMany({ where: { id, version } })).count);
   }, client);
  },
 };
}
