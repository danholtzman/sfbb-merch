import { z } from "zod";
import type { PrismaClient, SeasonDesign } from "../../generated/prisma/client";
import type { RequestContext, SeasonDesignsSnapshot, SeasonDesignView } from "../../domain/types";
import { db, withTransaction, assertVersionWrite, type DbTransaction } from "../../server/db";
import { AppError } from "../../domain/errors";
import { idSchema, versionSchema, normalizedName } from "../../domain/schemas";
import { validateSeasonReadiness } from "../seasons/service";
import { DEFAULT_DESIGN_NAME } from "../artwork/designs";
import { parseCatalog } from "./colors";

/**
 * Adding designs from gallery artwork: each checked artwork is one design's front or back
 * (side), and sharedArtworkId, when given, is every new design's other side, such as one
 * front logo with many backs.
 */
export const addSeasonDesignsSchema = z.strictObject({ artworkIds: z.array(idSchema).min(1).max(100), side: z.enum(["front", "back"]).default("front"), sharedArtworkId: idSchema.nullable().default(null), offerOnAll: z.boolean().default(true) });
export const seasonDesignInputSchema = z.strictObject({ name: z.string().trim().min(1).max(60), frontArtworkId: idSchema.nullable(), backArtworkId: idSchema.nullable() });
export const replaceArtworkSchema = z.strictObject({ side: z.enum(["front", "back"]), fromArtworkId: idSchema, toArtworkId: idSchema });
export const newSeasonDesignSchema = seasonDesignInputSchema.extend({ offerOnAll: z.boolean().default(false) });
export const offerChangesSchema = z.array(z.strictObject({ seasonDesignId: idSchema, styleId: idSchema, offered: z.boolean() })).min(1).max(5000);

function admin(ctx: RequestContext) { if (ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator access is required."); }
const sdInclude = { frontArtwork: true, backArtwork: true } as const;
function view(sd: SeasonDesign & { frontArtwork: { assetId: string } | null; backArtwork: { assetId: string } | null }): SeasonDesignView {
 return { id: sd.id, seasonId: sd.seasonId, name: sd.name, frontArtworkId: sd.frontArtworkId, backArtworkId: sd.backArtworkId, frontAssetId: sd.frontArtwork?.assetId ?? null, backAssetId: sd.backArtwork?.assetId ?? null, position: sd.position, version: sd.version };
}
async function itemFor(tx: DbTransaction, styleId: string) {
 const style = await tx.merchandiseStyle.findUnique({ where: { id: styleId }, include: { type: true, designs: { orderBy: { position: "asc" }, include: { _count: { select: { orderLines: true, placements: true } } } } } });
 if (!style) throw new AppError("NOT_FOUND", 404, "Merchandise not found.");
 return style;
}
async function bumpStyle(tx: DbTransaction, styleId: string) { await tx.merchandiseStyle.update({ where: { id: styleId }, data: { version: { increment: 1 } } }); }
/** The placeholder design every new item starts with: unused, unnamed and without artwork. */
function isPlaceholder(d: { seasonDesignId: string | null; normalizedName: string; frontArtworkId: string | null; backArtworkId: string | null; _count: { orderLines: number } }) {
 return !d.seasonDesignId && d.normalizedName === normalizedName(DEFAULT_DESIGN_NAME) && !d.frontArtworkId && !d.backArtworkId && !d._count.orderLines;
}

/**
 * Makes an item offer a season design. An item design with the same name becomes
 * the linked copy; otherwise a new design is added, starting from the placements of
 * the item's first placed design so it lands where the others do. An unused
 * placeholder "Main design" is removed once a real design arrives.
 */
export async function offerSeasonDesign(tx: DbTransaction, sd: SeasonDesign, styleId: string): Promise<boolean> {
 const style = await itemFor(tx, styleId);
 if (style.seasonId !== sd.seasonId) throw new AppError("INVALID_DESIGN", 422, "That design belongs to a different season.");
 if (!style.type.supportsArtwork) throw new AppError("INVALID_DESIGN", 422, `${style.type.name} merchandise doesn't support artwork.`);
 if (style.designs.some(d => d.seasonDesignId === sd.id)) return false;
 const artwork = { name: sd.name, normalizedName: sd.normalizedName, frontArtworkId: sd.frontArtworkId, backArtworkId: sd.backArtworkId };
 const same = style.designs.find(d => d.normalizedName === sd.normalizedName);
 if (same) await tx.design.update({ where: { id: same.id }, data: { ...artwork, seasonDesignId: sd.id, version: { increment: 1 } } });
 else {
  if (style.designs.length >= 100) throw new AppError("INVALID_INPUT", 422, `${style.name} already offers 100 designs, the most an item can have.`);
  const created = await tx.design.create({ data: { styleId, ...artwork, seasonDesignId: sd.id, position: (style.designs.at(-1)?.position ?? -1) + 1 } });
  const placed = style.designs.find(d => d._count.placements && !isPlaceholder(d)) ?? style.designs.find(d => d._count.placements);
  if (placed) for (const p of await tx.placement.findMany({ where: { designId: placed.id } })) await tx.placement.create({ data: { styleId, designId: created.id, colorId: p.colorId, scopeKey: p.scopeKey, side: p.side, x: p.x, y: p.y, width: p.width, rotation: p.rotation } });
  const placeholders = style.designs.filter(isPlaceholder);
  if (placeholders.length) await tx.design.deleteMany({ where: { id: { in: placeholders.map(d => d.id) } } });
 }
 await bumpStyle(tx, styleId); return true;
}
/** Stops an item offering a season design. Designs with orders, and an item's last design, stay. */
export async function withdrawSeasonDesign(tx: DbTransaction, sd: SeasonDesign, styleId: string): Promise<boolean> {
 const style = await itemFor(tx, styleId), design = style.designs.find(d => d.seasonDesignId === sd.id);
 if (!design) return false;
 if (design._count.orderLines) throw new AppError("DESIGN_IN_USE", 409, `“${sd.name}” on ${style.name} is used by an order, including any cancelled order, so ${style.name} keeps offering it.`);
 if (style.designs.length <= 1) throw new AppError("LAST_DESIGN", 409, `${style.name} needs at least one design. Check another design for it first.`);
 await tx.design.delete({ where: { id: design.id } });
 await bumpStyle(tx, styleId); return true;
}
/** Copies a season design's name and artwork to every item design linked to it. */
async function syncLinked(tx: DbTransaction, sd: SeasonDesign) {
 const linked = await tx.design.findMany({ where: { seasonDesignId: sd.id }, include: { style: true } });
 for (const design of linked) {
  if (await tx.design.findFirst({ where: { styleId: design.styleId, normalizedName: sd.normalizedName, id: { not: design.id } } })) throw new AppError("INVALID_INPUT", 422, `${design.style.name} already has its own design named “${sd.name}”. Choose a different name.`, { name: "Choose a different design name." });
  await tx.design.update({ where: { id: design.id }, data: { name: sd.name, normalizedName: sd.normalizedName, frontArtworkId: sd.frontArtworkId, backArtworkId: sd.backArtworkId, version: { increment: 1 } } });
  await bumpStyle(tx, design.styleId);
 }
}
async function seasonOf(tx: DbTransaction, id: string) {
 parseCatalog(idSchema, id); const season = await tx.season.findUnique({ where: { id } });
 if (!season) throw new AppError("NOT_FOUND", 404, "Season not found."); return season;
}
async function changed(tx: DbTransaction, seasonId: string) {
 if ((await tx.season.findUniqueOrThrow({ where: { id: seasonId } })).lifecycle === "PUBLISHED") await validateSeasonReadiness(tx, seasonId);
 await tx.season.update({ where: { id: seasonId }, data: { version: { increment: 1 } } });
}
async function galleryArtwork(tx: DbTransaction, ids: Array<string | null>) {
 for (const id of ids) if (id && !await tx.artwork.findUnique({ where: { id } })) throw new AppError("INVALID_ARTWORK", 422, "Choose artwork from the gallery. It may have been deleted.");
}
/** A name not yet used by the season's designs: "Crest", then "Crest 2", "Crest 3"… */
function freeName(name: string, taken: Set<string>) {
 for (let n = 1; ; n++) { const candidate = n === 1 ? name : `${name.slice(0, 56)} ${n}`; if (!taken.has(normalizedName(candidate))) { taken.add(normalizedName(candidate)); return candidate; } }
}
/**
 * Adds one season design with the front and back chosen for it. A design with the same
 * name and the same artwork is reused; the same name with other artwork is refused.
 */
export async function addSeasonDesign(tx: DbTransaction, seasonId: string, input: { name: string; frontArtworkId: string | null; backArtworkId: string | null }): Promise<SeasonDesign> {
 await galleryArtwork(tx, [input.frontArtworkId, input.backArtworkId]);
 const key = normalizedName(input.name), same = await tx.seasonDesign.findFirst({ where: { seasonId, normalizedName: key } });
 if (same) {
  if (same.frontArtworkId === input.frontArtworkId && same.backArtworkId === input.backArtworkId) return same;
  throw new AppError("INVALID_INPUT", 422, `This season already has a design named “${same.name}”. Choose a different name, or check that design instead.`, { name: "Choose a different design name." });
 }
 const last = await tx.seasonDesign.aggregate({ where: { seasonId }, _max: { position: true } });
 return tx.seasonDesign.create({ data: { seasonId, name: input.name, normalizedName: key, frontArtworkId: input.frontArtworkId, backArtworkId: input.backArtworkId, position: (last._max.position ?? -1) + 1 } });
}
export async function seasonDesignsSnapshot(tx: DbTransaction, seasonId: string): Promise<SeasonDesignsSnapshot> {
 const designs = await tx.seasonDesign.findMany({ where: { seasonId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], include: sdInclude });
 const styles = await tx.merchandiseStyle.findMany({ where: { seasonId, type: { supportsArtwork: true } }, orderBy: [{ position: "asc" }, { id: "asc" }], include: { type: true, colors: { orderBy: { position: "asc" } }, designs: { include: { _count: { select: { orderLines: true } } } } } });
 styles.sort((a, b) => a.type.position - b.type.position || a.type.name.localeCompare(b.type.name));
 return { designs: designs.map(view), items: styles.map(s => ({ id: s.id, name: s.name, typeId: s.typeId, typeName: s.type.name, colors: s.type.hasColors ? s.colors.map(c => c.hex) : [], designCount: s.designs.length, offers: s.designs.flatMap(d => d.seasonDesignId ? [{ seasonDesignId: d.seasonDesignId, designId: d.id, locked: d._count.orderLines > 0 }] : []) })) };
}

export function createSeasonDesignService(client: PrismaClient = db) {
 return {
  async list(ctx: RequestContext, seasonId: string): Promise<SeasonDesignsSnapshot> {
   admin(ctx); return withTransaction(async tx => { await seasonOf(tx, seasonId); return seasonDesignsSnapshot(tx, seasonId); }, client);
  },
  /** One season design per checked artwork, named after it. A design with the same front and back as an existing one is skipped. */
  async addFromArtwork(ctx: RequestContext, seasonId: string, raw: unknown): Promise<SeasonDesignsSnapshot> {
   admin(ctx); const input = parseCatalog(addSeasonDesignsSchema, raw);
   return withTransaction(async tx => {
    await seasonOf(tx, seasonId);
    const existing = await tx.seasonDesign.findMany({ where: { seasonId } });
    const pair = (front: string | null, back: string | null) => `${front ?? ""}|${back ?? ""}`;
    const taken = new Set(existing.map(d => d.normalizedName)), used = new Set(existing.map(d => pair(d.frontArtworkId, d.backArtworkId)));
    await galleryArtwork(tx, [input.sharedArtworkId]);
    let position = existing.reduce((max, d) => Math.max(max, d.position), -1) + 1;
    const created: SeasonDesign[] = [];
    for (const artworkId of [...new Set(input.artworkIds)]) {
     const frontArtworkId = input.side === "front" ? artworkId : input.sharedArtworkId, backArtworkId = input.side === "back" ? artworkId : input.sharedArtworkId === artworkId ? null : input.sharedArtworkId;
     if (used.has(pair(frontArtworkId, backArtworkId))) continue;
     const artwork = await tx.artwork.findUnique({ where: { id: artworkId } });
     if (!artwork) throw new AppError("INVALID_ARTWORK", 422, "Choose artwork from the gallery. It may have been deleted.");
     const name = freeName(artwork.name, taken); used.add(pair(frontArtworkId, backArtworkId));
     created.push(await tx.seasonDesign.create({ data: { seasonId, name, normalizedName: normalizedName(name), frontArtworkId, backArtworkId, position: position++ } }));
    }
    if (input.offerOnAll && created.length) {
     const styles = await tx.merchandiseStyle.findMany({ where: { seasonId, type: { supportsArtwork: true } }, select: { id: true } });
     for (const style of styles) for (const sd of created) await offerSeasonDesign(tx, sd, style.id);
    }
    await changed(tx, seasonId); return seasonDesignsSnapshot(tx, seasonId);
   }, client);
  },
  /** One new season design with its own front and back, offered on every item when offerOnAll. */
  async create(ctx: RequestContext, seasonId: string, raw: unknown): Promise<SeasonDesignsSnapshot> {
   admin(ctx); const { offerOnAll, ...input } = parseCatalog(newSeasonDesignSchema, raw);
   return withTransaction(async tx => {
    await seasonOf(tx, seasonId);
    const sd = await addSeasonDesign(tx, seasonId, input);
    if (offerOnAll) for (const style of await tx.merchandiseStyle.findMany({ where: { seasonId, type: { supportsArtwork: true } }, select: { id: true } })) await offerSeasonDesign(tx, sd, style.id);
    await changed(tx, seasonId); return seasonDesignsSnapshot(tx, seasonId);
   }, client);
  },
  /** Renames a season design or changes its artwork, on every item that offers it. */
  async update(ctx: RequestContext, id: string, version: number, raw: unknown): Promise<SeasonDesignsSnapshot> {
   admin(ctx); parseCatalog(idSchema, id); parseCatalog(versionSchema, version); const input = parseCatalog(seasonDesignInputSchema, raw);
   return withTransaction(async tx => {
    const sd = await tx.seasonDesign.findUnique({ where: { id } }); if (!sd) throw new AppError("NOT_FOUND", 404, "Design not found.");
    await galleryArtwork(tx, [input.frontArtworkId, input.backArtworkId]);
    const key = normalizedName(input.name);
    if (await tx.seasonDesign.findFirst({ where: { seasonId: sd.seasonId, normalizedName: key, id: { not: id } } })) throw new AppError("INVALID_INPUT", 422, "This season already has a design with that name.", { name: "Choose a different design name." });
    assertVersionWrite((await tx.seasonDesign.updateMany({ where: { id, version }, data: { name: input.name, normalizedName: key, frontArtworkId: input.frontArtworkId, backArtworkId: input.backArtworkId, version: { increment: 1 } } })).count);
    await syncLinked(tx, await tx.seasonDesign.findUniqueOrThrow({ where: { id } }));
    await changed(tx, sd.seasonId); return seasonDesignsSnapshot(tx, sd.seasonId);
   }, client);
  },
  /** Removes a season design and its copy on every item, unless an order uses one or an item would be left without designs. */
  async remove(ctx: RequestContext, id: string, version: number): Promise<SeasonDesignsSnapshot> {
   admin(ctx); parseCatalog(idSchema, id); parseCatalog(versionSchema, version);
   return withTransaction(async tx => {
    const sd = await tx.seasonDesign.findUnique({ where: { id }, include: { designs: { select: { styleId: true } } } }); if (!sd) throw new AppError("NOT_FOUND", 404, "Design not found.");
    if (sd.version !== version) assertVersionWrite(0);
    for (const { styleId } of sd.designs) await withdrawSeasonDesign(tx, sd, styleId);
    await tx.seasonDesign.delete({ where: { id } });
    await changed(tx, sd.seasonId); return seasonDesignsSnapshot(tx, sd.seasonId);
   }, client);
  },
  /** Swaps one artwork for another on one side of every season design using it, such as a new front logo. */
  async replaceArtwork(ctx: RequestContext, seasonId: string, raw: unknown): Promise<SeasonDesignsSnapshot> {
   admin(ctx); const input = parseCatalog(replaceArtworkSchema, raw);
   return withTransaction(async tx => {
    await seasonOf(tx, seasonId); await galleryArtwork(tx, [input.toArtworkId]);
    const field = input.side === "front" ? "frontArtworkId" : "backArtworkId";
    for (const sd of await tx.seasonDesign.findMany({ where: { seasonId, [field]: input.fromArtworkId } })) {
     await tx.seasonDesign.update({ where: { id: sd.id }, data: { [field]: input.toArtworkId, version: { increment: 1 } } });
     await syncLinked(tx, await tx.seasonDesign.findUniqueOrThrow({ where: { id: sd.id } }));
    }
    await changed(tx, seasonId); return seasonDesignsSnapshot(tx, seasonId);
   }, client);
  },
  /** Turns season designs on or off for items, all or nothing. */
  async setOffers(ctx: RequestContext, seasonId: string, raw: unknown): Promise<SeasonDesignsSnapshot> {
   admin(ctx); const changes = parseCatalog(offerChangesSchema, raw);
   return withTransaction(async tx => {
    await seasonOf(tx, seasonId);
    const designs = new Map((await tx.seasonDesign.findMany({ where: { seasonId } })).map(d => [d.id, d]));
    // Turn designs on first, so an item switching designs is never left with none.
    for (const change of [...changes].sort((a, b) => Number(b.offered) - Number(a.offered))) {
     const sd = designs.get(change.seasonDesignId); if (!sd) throw new AppError("NOT_FOUND", 404, "A design no longer exists. Reload and try again.");
     await (change.offered ? offerSeasonDesign : withdrawSeasonDesign)(tx, sd, change.styleId);
    }
    await changed(tx, seasonId); return seasonDesignsSnapshot(tx, seasonId);
   }, client);
  },
 };
}
