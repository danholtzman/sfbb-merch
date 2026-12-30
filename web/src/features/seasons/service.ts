import type { PrismaClient } from "../../generated/prisma/client";
import type { RequestContext, SeasonView } from "../../domain/types";
import { AppError } from "../../domain/errors";
import { db, withTransaction, assertVersionWrite, type DbTransaction } from "../../server/db";
import { idSchema, versionSchema } from "../../domain/schemas";
import { createSchema, settingsSchema, parse, validateDates, type CreateSeasonInput, type SeasonSettingsInput } from "./validation";
import { preferredSeason, seasonStatus } from "./clock";
import { offeredIn } from "../catalog/every-season";
export { isOrderingOpen, seasonStatus } from "./clock";
export type SeasonSummary = SeasonView & { status: string; styleCount: number; activeOrderCount: number; orderCount: number; openOrderCount: number };
/** Open and delivered-but-unpaid orders still need work, so they block a force delete. */
const unfinished = { cancelled: false, progress: { not: "COMPLETE" } } as const;
function admin(ctx: RequestContext) { if (ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator access is required."); }
async function current(tx: DbTransaction, id: string, expectedVersion: number) {
  parse(idSchema, id); parse(versionSchema, expectedVersion);
  const season = await tx.season.findUnique({ where: { id } });
  if (!season) throw new AppError("NOT_FOUND", 404, "Season not found.");
  assertVersionWrite(season.version === expectedVersion ? 1 : 0);
  return season;
}
async function noOverlap(tx: DbTransaction, season: SeasonView) {
  const conflict = await tx.season.findFirst({ where: { id: { not: season.id }, lifecycle: "PUBLISHED", opensOn: { lte: season.closesOn }, closesOn: { gte: season.opensOn } } });
  if (conflict) throw new AppError("SEASON_OVERLAP", 422, `These dates overlap the published season “${conflict.name}”. Opening and closing dates are inclusive.`, { opensOn: "Published ordering windows cannot share a day." });
}
export async function validateSeasonReadiness(tx: DbTransaction, id: string) {
  const published = (await tx.season.findUniqueOrThrow({ where: { id } })).lifecycle === "PUBLISHED";
  const styles = await tx.merchandiseStyle.findMany({ where: offeredIn(id), include: { type: true, colors: { orderBy: { position: "asc" } }, sizes: true, blankPhotos: true, designs: { include: { frontArtwork: { include: { asset: true } }, backArtwork: { include: { asset: true } } } } } });
  const fields: Record<string, string> = {};
  if (!styles.length) fields.styles = "Add at least one merchandise item.";
  for (const style of styles) {
    if (!style.colors.length || !style.sizes.length) fields[style.id] = `${style.name}: add at least one color and size.`;
    if (style.type.supportsArtwork && !style.designs.length) fields[`${style.id}.artwork`] = `${style.name}: add a design.`;
    // Every color needs its own product photo: there are no sample shapes. A back
    // photo is needed only when a design has back artwork to show on it.
    if (!published) {
      const sides = style.designs.some(d => d.backArtwork) ? ["front", "back"] as const : ["front"] as const;
      for (const color of style.colors) for (const side of sides) if (!style.blankPhotos.some(p => p.side === side && (p.colorId === color.id || p.colorId === null))) fields[`${color.id}.${side}Photo`] = `${style.name}, ${color.name}: upload a ${side} product photo.`;
    }
    for (const design of style.designs) {
      for (const side of ["front", "back"] as const) {
        const asset = (side === "front" ? design.frontArtwork : design.backArtwork)?.asset;
        if (!asset && (side === "back" || published)) continue;
        if (!asset || asset.mime !== "image/png" || asset.width <= 0 || asset.height <= 0 || asset.byteSize <= 0) fields[`${design.id}.${side}`] = `${style.name}, ${design.name}: choose ${side} artwork.`;
      }
    }
  }
  if (Object.keys(fields).length) throw new AppError("SEASON_NOT_READY", 422, "This season is not ready to publish.", fields);
}
export function createSeasonService(client: PrismaClient = db) {
  return {
    async listSeasons(ctx: RequestContext): Promise<SeasonSummary[]> {
      admin(ctx);
      const seasons = await client.season.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { _count: { select: { styles: true, everySeasonStyles: true, orders: { where: { cancelled: false } } } } } });
      const counts = async (where: object) => new Map((await client.order.groupBy({ by: ["seasonId"], where, _count: { _all: true } })).map(row => [row.seasonId, row._count._all]));
      const all = await counts({}), open = await counts(unfinished);
      return seasons.map(s => ({ id: s.id, name: s.name, opensOn: s.opensOn, closesOn: s.closesOn, announcement: s.announcement, lifecycle: s.lifecycle, version: s.version, status: seasonStatus(s, ctx.now), styleCount: s._count.styles + s._count.everySeasonStyles, activeOrderCount: s._count.orders, orderCount: all.get(s.id) ?? 0, openOrderCount: open.get(s.id) ?? 0 }));
    },
    async createSeason(ctx: RequestContext, raw: unknown): Promise<SeasonView> {
      admin(ctx); const input = parse(createSchema, raw); validateDates(input);
      if (input.reuseArtwork && !input.copyFromSeasonId) throw new AppError("INVALID_INPUT", 422, "Choose a season to copy first.");
      return withTransaction(async tx => {
        const source = input.copyFromSeasonId ? await tx.season.findUnique({ where: { id: input.copyFromSeasonId }, include: { seasonDesigns: true, merchGroups: { orderBy: { createdAt: "asc" }, include: { items: { include: { style: { select: { seasonId: true } } } }, colors: { include: { color: { select: { style: { select: { seasonId: true } } } } } } } }, styles: { orderBy: { position: "asc" }, include: { type: true, colors: { include: { colorPlacements: true } }, sizes: true, blankPhotos: true, designs: { orderBy: { position: "asc" } }, placements: true, artworkSwaps: { include: { placements: true } } } } } }) : null;
        if (input.copyFromSeasonId && !source) throw new AppError("NOT_FOUND", 404, "The source season no longer exists.");
        const { name, opensOn, closesOn, announcement } = input;
        // Every-season merchandise is offered in each new season; it can be skipped there later.
        const everySeason = await tx.merchandiseStyle.findMany({ where: { seasonId: null }, select: { id: true } });
        const season = await tx.season.create({ data: { name, opensOn, closesOn, announcement, everySeasonStyles: { create: everySeason.map(s => ({ styleId: s.id })) } } });
        // Season designs carry over like item designs: names always, artwork only when chosen.
        const seasonDesigns = new Map<string, string>();
        // All-seasons designs aren't copied: the new season's items keep offering them, with their artwork.
        const allSeasons = new Map((await tx.seasonDesign.findMany({ where: { seasonId: null } })).map(sd => [sd.id, sd]));
        for (const sd of source?.seasonDesigns ?? []) seasonDesigns.set(sd.id, (await tx.seasonDesign.create({ data: { seasonId: season.id, name: sd.name, normalizedName: sd.normalizedName, position: sd.position, ...(input.reuseArtwork ? { frontArtworkId: sd.frontArtworkId, backArtworkId: sd.backArtworkId } : {}) } })).id);
        // Groups are copied last, pointing at the copied items and colors. Every-season items are shared, so they keep their IDs.
        const copiedStyles = new Map<string, string>(), copiedColors = new Map<string, string>();
        for (const style of source?.styles ?? []) {
          const copy = await tx.merchandiseStyle.create({ data: { seasonId: season.id, name: style.name, description: style.description, manufacturerUrl: style.manufacturerUrl, productCode: style.productCode, unitPriceCents: style.unitPriceCents, cut: style.cut, typeId: style.typeId, personalizable: style.personalizable, personalizationLabel: style.personalizationLabel, personalizationMaxLength: style.personalizationMaxLength, personalizationRequired: style.personalizationRequired, personalizationPriceCents: style.personalizationPriceCents, position: style.position } });
          copiedStyles.set(style.id, copy.id);
          const colors = new Map<string, string>();
          for (const color of style.colors) {
            const newColor = await tx.styleColor.create({ data: { styleId: copy.id, name: color.name, normalizedName: color.normalizedName, hex: color.hex, position: color.position } }); colors.set(color.id, newColor.id); copiedColors.set(color.id, newColor.id);
          }
          for (const size of style.sizes) await tx.styleSize.create({ data: { styleId: copy.id, label: size.label, normalizedLabel: size.normalizedLabel, position: size.position, priceCents: size.priceCents } });
          for (const photo of style.blankPhotos) {
            const colorId = photo.colorId ? colors.get(photo.colorId) : null;
            if (photo.colorId && !colorId) throw new AppError("INVALID_CATALOG", 422, "The source has a blank photo with an invalid color.");
            await tx.blankPhoto.create({ data: { styleId: copy.id, colorId, scopeKey: colorId ?? "all", side: photo.side, assetId: photo.assetId } });
          }
          if (!style.type.supportsArtwork) continue;
          // Designs keep their names. Their gallery artwork and placements carry over only when chosen.
          const designs = new Map<string, string>();
          for (const design of style.designs) {
            const shared = design.seasonDesignId ? allSeasons.get(design.seasonDesignId) : undefined;
            const copied = await tx.design.create({ data: { styleId: copy.id, name: design.name, normalizedName: design.normalizedName, position: design.position, seasonDesignId: shared ? shared.id : design.seasonDesignId ? seasonDesigns.get(design.seasonDesignId) ?? null : null, ...(shared ? { frontArtworkId: shared.frontArtworkId, backArtworkId: shared.backArtworkId } : input.reuseArtwork ? { frontArtworkId: design.frontArtworkId, backArtworkId: design.backArtworkId } : {}) } });
            designs.set(design.id, copied.id);
          }
          if (!input.reuseArtwork) continue;
          for (const placement of style.placements) {
            const designId = designs.get(placement.designId), colorId = placement.colorId ? colors.get(placement.colorId) : null;
            if (!designId || (placement.colorId && !colorId)) throw new AppError("INVALID_CATALOG", 422, "The source has an invalid placement reference.");
            await tx.placement.create({ data: { styleId: copy.id, designId, colorId, scopeKey: colorId ?? "all", side: placement.side, x: placement.x, y: placement.y, width: placement.width, rotation: placement.rotation } });
          }
          for (const color of style.colors) for (const p of color.colorPlacements) {
            const colorId = colors.get(color.id);
            if (!colorId) throw new AppError("INVALID_CATALOG", 422, "The source has a placement with an invalid color.");
            await tx.colorPlacement.create({ data: { colorId, side: p.side, x: p.x, y: p.y, width: p.width, rotation: p.rotation } });
          }
          // Artwork swaps follow the artwork: each color keeps showing the same swapped artwork.
          for (const swap of style.artworkSwaps) {
            const colorId = colors.get(swap.colorId);
            if (!colorId) throw new AppError("INVALID_CATALOG", 422, "The source has an artwork swap with an invalid color.");
            await tx.artworkSwap.create({ data: { styleId: copy.id, colorId, fromArtworkId: swap.fromArtworkId, toArtworkId: swap.toArtworkId, placements: { create: swap.placements.map(p => ({ side: p.side, x: p.x, y: p.y, width: p.width, rotation: p.rotation })) } } });
          }
        }
        for (const group of source?.merchGroups ?? []) {
          const items = group.items.flatMap(i => { const styleId = i.style.seasonId === null ? i.styleId : copiedStyles.get(i.styleId); return styleId ? [{ styleId, seasonId: season.id, position: i.position }] : []; });
          const groupColors = group.colors.flatMap(c => { const colorId = c.color.style.seasonId === null ? c.colorId : copiedColors.get(c.colorId); return colorId ? [{ colorId, position: c.position }] : []; });
          await tx.merchGroup.create({ data: { seasonId: season.id, name: group.name, items: { create: items }, colors: { create: groupColors } } });
        }
        return season;
      }, client);
    },
    async updateSeason(ctx: RequestContext, id: string, expectedVersion: number, raw: unknown): Promise<SeasonView> {
      admin(ctx); const input = parse(settingsSchema, raw); validateDates(input);
      return withTransaction(async tx => {
        const season = await current(tx, id, expectedVersion);
        if (season.lifecycle === "PUBLISHED") await noOverlap(tx, { ...season, ...input });
        const result = await tx.season.updateMany({ where: { id, version: expectedVersion }, data: { ...input, version: { increment: 1 } } }); assertVersionWrite(result.count);
        return tx.season.findUniqueOrThrow({ where: { id } });
      }, client);
    },
    async publishSeason(ctx: RequestContext, id: string, expectedVersion: number): Promise<SeasonView> {
      admin(ctx); return withTransaction(async tx => {
        const season = await current(tx, id, expectedVersion);
        if (season.lifecycle !== "DRAFT") throw new AppError("INVALID_LIFECYCLE", 422, "Only a draft season can be published.");
        await noOverlap(tx, season); await validateSeasonReadiness(tx, id);
        const result = await tx.season.updateMany({ where: { id, version: expectedVersion }, data: { lifecycle: "PUBLISHED", version: { increment: 1 } } }); assertVersionWrite(result.count);
        return tx.season.findUniqueOrThrow({ where: { id } });
      }, client);
    },
    async deleteSeason(ctx: RequestContext, id: string, expectedVersion: number, options: { force?: boolean; confirmName?: string } = {}): Promise<{ selectedSeasonId: string; deletedOrderCount: number }> {
      admin(ctx); return withTransaction(async tx => {
        const season = await current(tx, id, expectedVersion);
        if (options.force && options.confirmName?.trim() !== season.name) throw new AppError("CONFIRMATION_MISMATCH", 422, "Type the season name exactly to confirm the force delete.", { confirmName: `Type “${season.name}”.` });
        if (await tx.season.count() <= 1) throw new AppError("LAST_SEASON", 409, "Keep at least one season. The last season cannot be deleted.");
        const orderCount = await tx.order.count({ where: { seasonId: id } });
        if (orderCount && !options.force) throw new AppError("SEASON_HAS_ORDERS", 409, "This season has orders, including any cancelled orders. Use Force delete to remove the season and all of its orders.");
        const open = await tx.order.count({ where: { seasonId: id, ...unfinished } });
        if (open) throw new AppError("SEASON_HAS_OPEN_ORDERS", 409, `This season has ${open} order${open === 1 ? "" : "s"} that ${open === 1 ? "is" : "are"} not complete or cancelled. Complete or cancel ${open === 1 ? "it" : "them"} before you force delete the season.`);
        if (orderCount) {
          // Force delete: orders restrict their parents, so remove them first.
          const orders = { order: { seasonId: id } };
          await tx.idempotencyRecord.deleteMany({ where: orders });
          await tx.orderLine.deleteMany({ where: orders });
          await tx.order.deleteMany({ where: { seasonId: id } });
        }
        const result = await tx.season.deleteMany({ where: { id, version: expectedVersion } }); assertVersionWrite(result.count);
        const remaining = await tx.season.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
        // Asset files are shared across copies. Unreferenced-file cleanup belongs to the asset service.
        return { selectedSeasonId: preferredSeason(remaining, ctx.now)!.id, deletedOrderCount: orderCount };
      }, client);
    },
  };
}
export const createSeason = (ctx: RequestContext, input: CreateSeasonInput) => createSeasonService().createSeason(ctx, input);
export const updateSeason = (ctx: RequestContext, id: string, version: number, input: SeasonSettingsInput) => createSeasonService().updateSeason(ctx, id, version, input);
export const publishSeason = (ctx: RequestContext, id: string, version: number) => createSeasonService().publishSeason(ctx, id, version);
export const deleteSeason = (ctx: RequestContext, id: string, version: number, options?: { force?: boolean; confirmName?: string }) => createSeasonService().deleteSeason(ctx, id, version, options);
