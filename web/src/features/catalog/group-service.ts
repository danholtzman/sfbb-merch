import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client";
import type { MerchGroupView, RequestContext } from "../../domain/types";
import { db, withTransaction, assertVersionWrite, type DbTransaction } from "../../server/db";
import { AppError } from "../../domain/errors";
import { idSchema, normalizedName, versionSchema } from "../../domain/schemas";
import { parseCatalog } from "./colors";
import { bumpSeasons, listedIn } from "./every-season";

/** colorIds: the colors members see, in order. When items share a color name, only the chosen item's color is listed. */
export const groupInputSchema = z.strictObject({ name: z.string().trim().min(1).max(60), styleIds: z.array(idSchema).min(2, "Choose at least two items.").max(50), colorIds: z.array(idSchema).max(500) });
export type GroupInput = z.output<typeof groupInputSchema>;
const include = { items: { orderBy: { position: "asc" } }, colors: { orderBy: { position: "asc" } } } as const;
function view(group: { id: string; name: string; version: number; items: Array<{ styleId: string }>; colors: Array<{ colorId: string }> }): MerchGroupView {
 return { id: group.id, name: group.name, version: group.version, styleIds: group.items.map(i => i.styleId), colorIds: group.colors.map(c => c.colorId) };
}
function admin(ctx: RequestContext) { if (ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator access is required."); }

/** A season's groups, oldest first. */
export async function groupsIn(tx: DbTransaction, seasonId: string): Promise<MerchGroupView[]> {
 return (await tx.merchGroup.findMany({ where: { seasonId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include })).map(view);
}
/** Removes groups left with fewer than two items, after an item was deleted or left a season. */
export async function dropSmallGroups(tx: DbTransaction, seasonIds: string[]) {
 const groups = await tx.merchGroup.findMany({ where: { seasonId: { in: seasonIds } }, select: { id: true, _count: { select: { items: true } } } });
 await tx.merchGroup.deleteMany({ where: { id: { in: groups.filter(g => g._count.items < 2).map(g => g.id) } } });
}

/** Checks the items can share one card, and returns the rows to save. */
async function rows(tx: DbTransaction, seasonId: string, input: GroupInput, groupId?: string) {
 if (new Set(input.styleIds).size !== input.styleIds.length) throw new AppError("INVALID_INPUT", 422, "Each item can be in a group only once.");
 const styles = await tx.merchandiseStyle.findMany({ where: { AND: [{ id: { in: input.styleIds } }, listedIn(seasonId)] }, include: { type: true, colors: true } });
 if (styles.length !== input.styleIds.length) throw new AppError("INVALID_GROUP", 422, "An item is no longer in this season. Reload and try again.");
 if (new Set(styles.map(s => s.typeId)).size > 1) throw new AppError("INVALID_GROUP", 422, "Only items of the same merchandise type can be grouped.");
 if (!styles[0].type.hasColors) throw new AppError("INVALID_GROUP", 422, `${styles[0].type.name} merchandise has no colors to choose between, so it can't be grouped.`);
 const taken = await tx.merchGroupItem.findFirst({ where: { seasonId, styleId: { in: input.styleIds }, ...(groupId ? { groupId: { not: groupId } } : {}) }, include: { group: true, style: true } });
 if (taken) throw new AppError("ALREADY_GROUPED", 409, `${taken.style.name} is already in the group “${taken.group.name}”.`);
 const colors = new Map(styles.flatMap(s => s.colors.map(c => [c.id, normalizedName(c.name)] as const))), names = input.colorIds.map(id => colors.get(id));
 if (names.some(n => n === undefined)) throw new AppError("INVALID_COLOR", 422, "A color no longer belongs to these items. Reload and try again.");
 if (new Set(names).size !== names.length) throw new AppError("INVALID_COLOR", 422, "Choose one item for each color.");
 return { items: { create: input.styleIds.map((styleId, position) => ({ styleId, seasonId, position })) }, colors: { create: input.colorIds.map((colorId, position) => ({ colorId, position })) } };
}

export function createGroupService(client: PrismaClient = db) {
 return {
  async createGroup(ctx: RequestContext, seasonId: string, raw: unknown): Promise<MerchGroupView> {
   admin(ctx); parseCatalog(idSchema, seasonId); const input = parseCatalog(groupInputSchema, raw);
   return withTransaction(async tx => {
    if (!await tx.season.findUnique({ where: { id: seasonId } })) throw new AppError("NOT_FOUND", 404, "Season not found.");
    const group = await tx.merchGroup.create({ data: { seasonId, name: input.name, ...await rows(tx, seasonId, input) }, include });
    await bumpSeasons(tx, [seasonId]); return view(group);
   }, client);
  },
  async updateGroup(ctx: RequestContext, id: string, version: number, raw: unknown): Promise<MerchGroupView> {
   admin(ctx); parseCatalog(idSchema, id); parseCatalog(versionSchema, version); const input = parseCatalog(groupInputSchema, raw);
   return withTransaction(async tx => {
    const group = await tx.merchGroup.findUnique({ where: { id } }); if (!group) throw new AppError("NOT_FOUND", 404, "Group not found.");
    const data = await rows(tx, group.seasonId, input, id);
    assertVersionWrite((await tx.merchGroup.updateMany({ where: { id, version }, data: { version: { increment: 1 } } })).count);
    await tx.merchGroupItem.deleteMany({ where: { groupId: id } }); await tx.merchGroupColor.deleteMany({ where: { groupId: id } });
    const saved = await tx.merchGroup.update({ where: { id }, data: { name: input.name, ...data }, include });
    await bumpSeasons(tx, [group.seasonId]); return view(saved);
   }, client);
  },
  /** Ungroups the items. Each goes back to its own card; nothing about the items changes. */
  async deleteGroup(ctx: RequestContext, id: string, version: number): Promise<void> {
   admin(ctx); parseCatalog(idSchema, id); parseCatalog(versionSchema, version);
   return withTransaction(async tx => {
    const group = await tx.merchGroup.findUnique({ where: { id } }); if (!group) throw new AppError("NOT_FOUND", 404, "Group not found.");
    assertVersionWrite((await tx.merchGroup.deleteMany({ where: { id, version } })).count);
    await bumpSeasons(tx, [group.seasonId]);
   }, client);
  },
 };
}
