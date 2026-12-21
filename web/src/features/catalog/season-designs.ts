import { z } from "zod";
import type { PrismaClient, SeasonDesign } from "../../generated/prisma/client";
import type { RequestContext, SeasonDesignsSnapshot, SeasonDesignView } from "../../domain/types";
import { db, withTransaction, assertVersionWrite, type DbTransaction } from "../../server/db";
import { AppError } from "../../domain/errors";
import { idSchema, versionSchema, normalizedName } from "../../domain/schemas";
import { validateSeasonReadiness } from "../seasons/service";
import { DEFAULT_DESIGN_NAME } from "../artwork/designs";
import { parseCatalog } from "./colors";
import { offeredIn } from "./every-season";

/**
 * Adding designs from gallery artwork: each checked artwork is one design's front or back
 * (side), and sharedArtworkId, when given, is every new design's other side, such as one
 * front logo with many backs.
 */
export const addSeasonDesignsSchema = z.strictObject({ artworkIds: z.array(idSchema).min(1).max(100), side: z.enum(["front", "back"]).default("front"), sharedArtworkId: idSchema.nullable().default(null), offerOnAll: z.boolean().default(true) });
export const seasonDesignInputSchema = z.strictObject({ name: z.string().trim().min(1).max(60), frontArtworkId: idSchema.nullable(), backArtworkId: idSchema.nullable() });
/**
 * Editing a design. allSeasons, when given, turns "all seasons" on or off. seasonId is the
 * season being viewed: the snapshot returned is that season's, and an all-seasons design
 * turned off stays in it.
 */
export const updateSeasonDesignSchema = seasonDesignInputSchema.extend({ allSeasons: z.boolean().optional(), seasonId: idSchema.optional() });
export const replaceArtworkSchema = z.strictObject({ side: z.enum(["front", "back"]), fromArtworkId: idSchema, toArtworkId: idSchema });
export const newSeasonDesignSchema = seasonDesignInputSchema.extend({ offerOnAll: z.boolean().default(false), allSeasons: z.boolean().default(false) });
export const offerChangesSchema = z.array(z.strictObject({ seasonDesignId: idSchema, styleId: idSchema, offered: z.boolean() })).min(1).max(5000);

function admin(ctx: RequestContext) { if (ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator access is required."); }
const sdInclude = { frontArtwork: true, backArtwork: true } as const;
type Offered = Array<SeasonDesignView["offeredIn"][number] & { opensOn?: string }>;
function view(sd: SeasonDesign & { frontArtwork: { assetId: string } | null; backArtwork: { assetId: string } | null }, offeredIn: Offered = []): SeasonDesignView {
 return { id: sd.id, seasonId: sd.seasonId, allSeasons: sd.seasonId === null, offeredIn, name: sd.name, frontArtworkId: sd.frontArtworkId, backArtworkId: sd.backArtworkId, frontAssetId: sd.frontArtwork?.assetId ?? null, backAssetId: sd.backArtwork?.assetId ?? null, position: sd.position, version: sd.version };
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
 if (sd.seasonId !== null && style.seasonId === null) throw new AppError("INVALID_DESIGN", 422, `${style.name} is offered every season, so it can offer only all-seasons designs. Turn on “Use in all seasons” for “${sd.name}” first.`);
 if (sd.seasonId !== null && style.seasonId !== sd.seasonId) throw new AppError("INVALID_DESIGN", 422, "That design belongs to a different season.");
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
/** The designs a season shows: its own and every all-seasons design. */
export const visibleIn = (seasonId: string) => ({ OR: [{ seasonId }, { seasonId: null }] });
/** The seasons whose items offer a design; an every-season item counts in each season that offers it. */
async function seasonsOffering(tx: DbTransaction, seasonDesignId: string) {
 return [...new Set((await tx.design.findMany({ where: { seasonDesignId }, select: { style: { select: { seasonId: true, offeredSeasons: { select: { seasonId: true } } } } } })).flatMap(d => d.style.seasonId ? [d.style.seasonId] : d.style.offeredSeasons.map(o => o.seasonId)))];
}
/** A design that already uses this name where the design would show. */
async function nameTaken(tx: DbTransaction, seasonId: string | null, key: string, exceptId?: string) {
 return tx.seasonDesign.findFirst({ where: { normalizedName: key, ...(exceptId ? { id: { not: exceptId } } : {}), ...(seasonId === null ? {} : visibleIn(seasonId)) }, include: { season: true } });
}
function nameTakenError(other: { name: string; seasonId: string | null; season: { name: string } | null }) {
 const where = other.seasonId === null ? "An all-seasons design" : `${other.season?.name ?? "Another season"} has a design that`;
 return new AppError("INVALID_INPUT", 422, `${where} is already named “${other.name}”. Choose a different name.`, { name: "Choose a different design name." });
}
const sameArtwork = (a: { frontArtworkId: string | null; backArtworkId: string | null }, b: { frontArtworkId: string | null; backArtworkId: string | null }) => a.frontArtworkId === b.frontArtworkId && a.backArtworkId === b.backArtworkId;
/**
 * Makes a season design appear in every season. Another season's design with the same
 * name and the same artwork is the same design: its items now offer this one instead.
 * The same name with other artwork is refused. Returns the seasons that changed.
 */
async function makeAllSeasons(tx: DbTransaction, sd: SeasonDesign): Promise<string[]> {
 const touched = new Set<string>(sd.seasonId ? [sd.seasonId] : []);
 for (const other of await tx.seasonDesign.findMany({ where: { normalizedName: sd.normalizedName, id: { not: sd.id } }, include: { season: true } })) {
  if (other.seasonId === null || !sameArtwork(other, sd)) throw new AppError("INVALID_INPUT", 422, other.seasonId === null ? `An all-seasons design is already named “${other.name}”. Choose a different name.` : `${other.season?.name ?? "Another season"} has its own “${other.name}” with different artwork. Rename one of them first.`, { name: "Choose a different design name." });
  for (const seasonId of await seasonsOffering(tx, other.id)) touched.add(seasonId);
  await tx.design.updateMany({ where: { seasonDesignId: other.id }, data: { seasonDesignId: sd.id } });
  await tx.seasonDesign.delete({ where: { id: other.id } });
  touched.add(other.seasonId);
 }
 const last = await tx.seasonDesign.aggregate({ where: { seasonId: null }, _max: { position: true } });
 await tx.seasonDesign.update({ where: { id: sd.id }, data: { seasonId: null, position: (last._max.position ?? -1) + 1, version: { increment: 1 } } });
 for (const seasonId of await seasonsOffering(tx, sd.id)) touched.add(seasonId);
 return [...touched];
}
/**
 * Turns "all seasons" off. The design stays in the season being viewed. Every other
 * season whose items offer it gets its own copy, so later edits change only that season.
 * Returns the seasons that changed.
 */
async function makeSeasonOnly(tx: DbTransaction, sd: SeasonDesign, homeSeasonId: string): Promise<string[]> {
 const linked = await tx.design.findMany({ where: { seasonDesignId: sd.id }, select: { id: true, style: { select: { seasonId: true, name: true } } } });
 const everySeason = linked.find(d => d.style.seasonId === null);
 if (everySeason) throw new AppError("INVALID_DESIGN", 409, `${everySeason.style.name} is offered every season and offers “${sd.name}”, so it stays an all-seasons design. Stop offering it on ${everySeason.style.name} first.`);
 const bySeason = new Map<string, string[]>();
 for (const d of linked) bySeason.set(d.style.seasonId!, [...bySeason.get(d.style.seasonId!) ?? [], d.id]);
 const position = async (seasonId: string) => ((await tx.seasonDesign.aggregate({ where: { seasonId }, _max: { position: true } }))._max.position ?? -1) + 1;
 for (const [seasonId, ids] of bySeason) {
  if (seasonId === homeSeasonId) continue;
  const copy = await tx.seasonDesign.create({ data: { seasonId, name: sd.name, normalizedName: sd.normalizedName, frontArtworkId: sd.frontArtworkId, backArtworkId: sd.backArtworkId, position: await position(seasonId) } });
  await tx.design.updateMany({ where: { id: { in: ids } }, data: { seasonDesignId: copy.id } });
 }
 await tx.seasonDesign.update({ where: { id: sd.id }, data: { seasonId: homeSeasonId, position: await position(homeSeasonId), version: { increment: 1 } } });
 return [...new Set([homeSeasonId, ...bySeason.keys()])];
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
 const key = normalizedName(input.name), same = await tx.seasonDesign.findFirst({ where: { normalizedName: key, ...visibleIn(seasonId) } });
 if (same) {
  if (sameArtwork(same, input)) return same;
  throw new AppError("INVALID_INPUT", 422, `This season already has a design named “${same.name}”. Choose a different name, or check that design instead.`, { name: "Choose a different design name." });
 }
 const last = await tx.seasonDesign.aggregate({ where: { seasonId }, _max: { position: true } });
 return tx.seasonDesign.create({ data: { seasonId, name: input.name, normalizedName: key, frontArtworkId: input.frontArtworkId, backArtworkId: input.backArtworkId, position: (last._max.position ?? -1) + 1 } });
}
export async function seasonDesignsSnapshot(tx: DbTransaction, seasonId: string): Promise<SeasonDesignsSnapshot> {
 // All-seasons designs come first.
 const designs = (await tx.seasonDesign.findMany({ where: visibleIn(seasonId), orderBy: [{ position: "asc" }, { createdAt: "asc" }], include: sdInclude })).sort((a, b) => Number(a.seasonId !== null) - Number(b.seasonId !== null));
 const offered = new Map<string, Offered>();
 const allIds = designs.filter(d => d.seasonId === null).map(d => d.id);
 if (allIds.length) for (const d of await tx.design.findMany({ where: { seasonDesignId: { in: allIds } }, select: { seasonDesignId: true, style: { select: { season: { select: { id: true, name: true, opensOn: true } }, offeredSeasons: { select: { season: { select: { id: true, name: true, opensOn: true } } } } } } } })) {
  const list = offered.get(d.seasonDesignId!) ?? [];
  // An every-season item counts in each season that offers it.
  for (const season of d.style.season ? [d.style.season] : d.style.offeredSeasons.map(o => o.season)) {
   const entry = list.find(e => e.seasonId === season.id);
   if (entry) entry.items++; else list.push({ seasonId: season.id, name: season.name, items: 1, opensOn: season.opensOn });
  }
  offered.set(d.seasonDesignId!, list);
 }
 for (const [id, list] of offered) offered.set(id, list.sort((a, b) => (a.opensOn ?? "").localeCompare(b.opensOn ?? "")).map(e => ({ seasonId: e.seasonId, name: e.name, items: e.items })));
 const styles = await tx.merchandiseStyle.findMany({ where: { AND: [offeredIn(seasonId), { type: { supportsArtwork: true } }] }, orderBy: [{ position: "asc" }, { id: "asc" }], include: { type: true, colors: { orderBy: { position: "asc" } }, designs: { include: { _count: { select: { orderLines: true } } } } } });
 styles.sort((a, b) => a.type.position - b.type.position || a.type.name.localeCompare(b.type.name));
 return { designs: designs.map(d => view(d, offered.get(d.id))), items: styles.map(s => ({ id: s.id, name: s.name, everySeason: s.seasonId === null, typeId: s.typeId, typeName: s.type.name, colors: s.type.hasColors ? s.colors.map(c => c.hex) : [], designCount: s.designs.length, offers: s.designs.flatMap(d => d.seasonDesignId ? [{ seasonDesignId: d.seasonDesignId, designId: d.id, locked: d._count.orderLines > 0 }] : []) })) };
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
    const existing = await tx.seasonDesign.findMany({ where: visibleIn(seasonId) });
    const pair = (front: string | null, back: string | null) => `${front ?? ""}|${back ?? ""}`;
    const taken = new Set(existing.map(d => d.normalizedName)), used = new Set(existing.map(d => pair(d.frontArtworkId, d.backArtworkId)));
    await galleryArtwork(tx, [input.sharedArtworkId]);
    let position = existing.filter(d => d.seasonId === seasonId).reduce((max, d) => Math.max(max, d.position), -1) + 1;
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
  /** One new season design with its own front and back, offered on every item when offerOnAll, and in every season when allSeasons. */
  async create(ctx: RequestContext, seasonId: string, raw: unknown): Promise<SeasonDesignsSnapshot> {
   admin(ctx); const { offerOnAll, allSeasons, ...input } = parseCatalog(newSeasonDesignSchema, raw);
   return withTransaction(async tx => {
    await seasonOf(tx, seasonId);
    let sd = await addSeasonDesign(tx, seasonId, input);
    if (allSeasons && sd.seasonId !== null) {
     for (const touched of await makeAllSeasons(tx, sd)) if (touched !== seasonId) await changed(tx, touched);
     sd = await tx.seasonDesign.findUniqueOrThrow({ where: { id: sd.id } });
    }
    // Every-season items can offer only all-seasons designs.
    if (offerOnAll) for (const style of await tx.merchandiseStyle.findMany({ where: { AND: [sd.seasonId === null ? offeredIn(seasonId) : { seasonId }, { type: { supportsArtwork: true } }] }, select: { id: true } })) await offerSeasonDesign(tx, sd, style.id);
    await changed(tx, seasonId); return seasonDesignsSnapshot(tx, seasonId);
   }, client);
  },
  /**
   * Renames a season design or changes its artwork, on every item that offers it, in
   * every season for an all-seasons design. allSeasons turns "all seasons" on or off.
   */
  async update(ctx: RequestContext, id: string, version: number, raw: unknown): Promise<SeasonDesignsSnapshot> {
   admin(ctx); parseCatalog(idSchema, id); parseCatalog(versionSchema, version); const { allSeasons, seasonId: viewing, ...input } = parseCatalog(updateSeasonDesignSchema, raw);
   return withTransaction(async tx => {
    const sd = await tx.seasonDesign.findUnique({ where: { id } }); if (!sd) throw new AppError("NOT_FOUND", 404, "Design not found.");
    const seasonId = viewing ?? sd.seasonId;
    if (!seasonId) throw new AppError("INVALID_INPUT", 422, "Choose the season you're working in.");
    if (sd.seasonId !== null && sd.seasonId !== seasonId) throw new AppError("INVALID_DESIGN", 422, "That design belongs to a different season.");
    await seasonOf(tx, seasonId);
    await galleryArtwork(tx, [input.frontArtworkId, input.backArtworkId]);
    // Other seasons' designs with this name are checked when the design becomes all-seasons.
    const key = normalizedName(input.name), clash = await nameTaken(tx, sd.seasonId, key, id);
    if (clash) throw nameTakenError(clash);
    assertVersionWrite((await tx.seasonDesign.updateMany({ where: { id, version }, data: { name: input.name, normalizedName: key, frontArtworkId: input.frontArtworkId, backArtworkId: input.backArtworkId, version: { increment: 1 } } })).count);
    const touched = new Set([seasonId, ...await seasonsOffering(tx, id)]);
    const saved = await tx.seasonDesign.findUniqueOrThrow({ where: { id } });
    if (allSeasons === true && saved.seasonId !== null) for (const s of await makeAllSeasons(tx, saved)) touched.add(s);
    if (allSeasons === false && saved.seasonId === null) for (const s of await makeSeasonOnly(tx, saved, seasonId)) touched.add(s);
    await syncLinked(tx, await tx.seasonDesign.findUniqueOrThrow({ where: { id } }));
    for (const s of touched) await changed(tx, s);
    return seasonDesignsSnapshot(tx, seasonId);
   }, client);
  },
  /** Removes a season design and its copy on every item, unless an order uses one or an item would be left without designs. */
  /** viewing: the season being viewed, whose snapshot is returned; needed for an all-seasons design, which is removed from every season. */
  async remove(ctx: RequestContext, id: string, version: number, viewing?: string): Promise<SeasonDesignsSnapshot> {
   admin(ctx); parseCatalog(idSchema, id); parseCatalog(versionSchema, version); if (viewing) parseCatalog(idSchema, viewing);
   return withTransaction(async tx => {
    const sd = await tx.seasonDesign.findUnique({ where: { id }, include: { designs: { select: { styleId: true } } } }); if (!sd) throw new AppError("NOT_FOUND", 404, "Design not found.");
    const seasonId = viewing ?? sd.seasonId;
    if (!seasonId) throw new AppError("INVALID_INPUT", 422, "Choose the season you're working in.");
    if (sd.version !== version) assertVersionWrite(0);
    const offering = await seasonsOffering(tx, id);
    for (const { styleId } of sd.designs) await withdrawSeasonDesign(tx, sd, styleId);
    await tx.seasonDesign.delete({ where: { id } });
    for (const s of new Set([seasonId, ...offering])) await changed(tx, s);
    return seasonDesignsSnapshot(tx, seasonId);
   }, client);
  },
  /** Swaps one artwork for another on one side of every season design using it, such as a new front logo. All-seasons designs are left as they are. */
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
    const designs = new Map((await tx.seasonDesign.findMany({ where: visibleIn(seasonId) })).map(d => [d.id, d]));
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
