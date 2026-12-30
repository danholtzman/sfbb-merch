import type { PrismaClient } from "../../generated/prisma/client";
import type { RequestContext, OrderView, SeasonView, ShopGroupView, StyleView } from "../../domain/types";
import type { CompositeSpec } from "../artwork/composite";
/** types lists the merchandise types this season offers, in the admin's type order. groups lists the items that share one card. */
export type ShopData = { season: SeasonView | null; styles: StyleView[]; types?: Array<{ id: string; name: string }>; groups?: ShopGroupView[]; open: boolean; preview: boolean; status: string; confirmationEmailsEnabled: boolean };
export type MemberOrder = OrderView & { season: SeasonView; canEdit: boolean; catalog: ShopData; previews: Record<string, { front: CompositeSpec; back: CompositeSpec }> };
import { db, withTransaction, type DbTransaction } from "../../server/db";
import { AppError } from "../../domain/errors";
import { idSchema } from "../../domain/schemas";
import { isOrderingOpen, seasonStatus } from "../seasons/clock";
import { resolvePlacement } from "../artwork/composite";
import { backPhotoColorIds } from "../artwork/photo-sides";
import { offeredIn, seasonItemsFirst } from "../catalog/every-season";
import { groupsIn } from "../catalog/group-service";
import { designInclude, designView } from "../artwork/designs";
import { swapInclude, swapView } from "../artwork/swaps";
import { swapOnColor } from "../artwork/service";
import { confirmationEmailsEnabled } from "../../server/order-email";
import { personalizationOf } from "../merch-types/personalization";
import { typeOptionsOf } from "../merch-types/options";
async function catalog(tx: DbTransaction, season: SeasonView, now: Date, preview = false): Promise<ShopData> {
 const styles = seasonItemsFirst(await tx.merchandiseStyle.findMany({ where: offeredIn(season.id), orderBy: [{ position: "asc" }, { id: "asc" }], include: { type: true, colors: { orderBy: { position: "asc" } }, sizes: { orderBy: { position: "asc" } }, designs: designInclude, blankPhotos: { select: { side: true, colorId: true } }, artworkSwaps: swapInclude } }));
 const types = [...new Map(styles.map(s => [s.typeId, s.type])).values()].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)).map(t => ({ id: t.id, name: t.name }));
 const groups = (await groupsIn(tx, season.id)).map(({ id, styleIds, colorIds }) => ({ id, styleIds, colorIds }));
 return { season, types, groups, styles: styles.map(s => ({ id: s.id, seasonId: s.seasonId, everySeason: s.seasonId === null, name: s.name, description: s.description, manufacturerUrl: s.manufacturerUrl, unitPriceCents: s.unitPriceCents, cut: s.cut, typeId: s.typeId, typeName: s.type.name, supportsArtwork: s.type.supportsArtwork, ...typeOptionsOf(s.type), personalization: personalizationOf(s), version: s.version, colors: s.colors.map(c => ({ id: c.id, name: c.name, hex: c.hex, position: c.position })), sizes: s.sizes.map(z => ({ id: z.id, label: z.label, position: z.position, priceCents: z.priceCents })), backPhotoColorIds: backPhotoColorIds(s.colors,s.blankPhotos), artworkSwaps: s.artworkSwaps.map(swapView), designs: s.designs.map(designView) })), open: !preview && isOrderingOpen(season, now), preview, status: seasonStatus(season, now), confirmationEmailsEnabled: confirmationEmailsEnabled() };
}
export function createMemberData(client: PrismaClient = db) { return {
 async shop(ctx: RequestContext, previewId?: string): Promise<ShopData> {
  if (previewId !== undefined && ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator preview only.");
  if (previewId !== undefined && !idSchema.safeParse(previewId).success) throw new AppError("NOT_FOUND", 404, "Season not found.");
  return withTransaction(async tx => {
   const seasons = await tx.season.findMany({ where: previewId ? { id: previewId } : { lifecycle: "PUBLISHED" }, orderBy: [{ opensOn: "desc" }, { id: "asc" }] });
   const season = seasons.find(s => isOrderingOpen(s, ctx.now)) ?? seasons[0];
   if (previewId && !season) throw new AppError("NOT_FOUND", 404, "Season not found.");
   return season ? catalog(tx, season, ctx.now, previewId !== undefined) : { season: null, styles: [], open: false, preview: false, status: "", confirmationEmailsEnabled: confirmationEmailsEnabled() };
  }, client);
 },
 // Called only after the order service has authorized lookup/mutation. No public ID resolver.
 async present(ctx: RequestContext, order: OrderView): Promise<MemberOrder> {
  return withTransaction(async tx => {
   const season = await tx.season.findUniqueOrThrow({ where: { id: order.seasonId } });
   const previews: MemberOrder["previews"] = {};
   for (const line of order.lines) {
    const style = await tx.merchandiseStyle.findUniqueOrThrow({ where: { id: line.styleId } });
    const design = line.designId ? await tx.design.findUniqueOrThrow({ where: { id: line.designId }, include: { frontArtwork: true, backArtwork: true } }) : null;
    const pair = {} as { front: CompositeSpec; back: CompositeSpec };
    for (const side of ["front", "back"] as const) {
     const where = { styleId: line.styleId, side, scopeKey: { in: ["all", line.colorId] } };
     const photos = await tx.blankPhoto.findMany({ where });
     const placements = design ? await tx.placement.findMany({ where: { ...where, designId: design.id } }) : [];
     const blank = photos.find(p => p.colorId === line.colorId) ?? photos.find(p => p.colorId === null);
     const artwork = design ? (side === "front" ? design.frontArtwork : design.backArtwork) : null, swap = await swapOnColor(tx, line.colorId, artwork, side);
     const asset = swap?.toArtwork.assetId ?? artwork?.assetId ?? null;
     pair[side] = { blankUrl: blank ? `/api/assets/${blank.assetId}` : null, artworkUrl: asset ? `/api/assets/${asset}` : null, cut: style.cut, color: line.colorHex, side, placement: resolvePlacement(placements.find(p => p.colorId === null) ?? null, placements.find(p => p.colorId === line.colorId) ?? null, swap?.placements[0] ?? null, await tx.colorPlacement.findUnique({ where: { colorId_side: { colorId: line.colorId, side } } })) };
    }
    previews[line.id] = pair;
   }
   return { ...order, season, canEdit: isOrderingOpen(season, ctx.now) && order.progress === "OPEN", catalog: await catalog(tx, season, ctx.now), previews };
  }, client);
 }
}; }
