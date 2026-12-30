import { randomUUID } from "node:crypto";
import type { PrismaClient, Prisma } from "../../generated/prisma/client";
import type { MerchGroupView, RequestContext, StyleView } from "../../domain/types";
import { db, withTransaction, assertVersionWrite, type DbTransaction } from "../../server/db";
import { AppError } from "../../domain/errors";
import { centsSchema, idSchema, versionSchema, normalizedName } from "../../domain/schemas";
import { validateSeasonReadiness } from "../seasons/service";
import { colorsSchema, sizesSchema, validateSizeLabels, type SizeInput, createStyleSchema, designInputSchema, artworkSwapsSchema, styleDetailsSchema, parseCatalog, uniqueSizes, validateColorNames, type ColorInput, type CreateStyleInput, type DesignInput } from "./colors";
import { designInclude, designView, DEFAULT_DESIGN_NAME } from "../artwork/designs";
import { swapInclude, swapView } from "../artwork/swaps";
import { backPhotoColorIds } from "../artwork/photo-sides";
import { personalizationData, personalizationOf } from "../merch-types/personalization";
import { typeOptionsOf } from "../merch-types/options";
import { offerSeasonDesign, visibleIn, withdrawSeasonDesign } from "./season-designs";
import { bumpSeasons, listedIn, offeredIn, seasonItemsFirst, seasonsOfStyle, startingSeasons } from "./every-season";
import { dropSmallGroups, groupsIn } from "./group-service";
const include = { type: true, colors: { orderBy: { position: "asc" }, include: { colorPlacements: { select: { side: true } } } }, sizes: { orderBy: { position: "asc" } }, designs: designInclude, orderLines: { select: { colorId: true, designId: true, sizeId: true } }, blankPhotos: { select: { side: true, colorId: true, assetId: true } }, artworkSwaps: swapInclude, offeredSeasons: { select: { seasonId: true } } } as const;
type LoadedStyle = Prisma.MerchandiseStyleGetPayload<{ include: typeof include }>;
/** A product photo: colorId null applies to every color. */
export type StylePhoto = { colorId: string | null; side: "front" | "back"; assetId: string };
/** offeredSeasonIds: for an every-season item, the seasons that offer it (the rest skip it). */
/** colorPlacements: the colors and sides with a placement of their own for every design. */
export type CatalogStyle = StyleView & { colorPlacements: Array<{ colorId: string; side: "front" | "back" }>; productCode: string; offeredSeasonIds: string[]; photos: StylePhoto[]; orderedColorIds: string[]; orderedSizeIds: string[]; orderedDesignIds: string[]; removedColorIds?: string[]; removedDesignIds?: string[] };
export type CatalogSnapshot = { styles: CatalogStyle[]; groups: MerchGroupView[] };
function view(style: LoadedStyle): CatalogStyle {
 return { id: style.id, seasonId: style.seasonId, everySeason: style.seasonId === null, offeredSeasonIds: style.offeredSeasons.map(s => s.seasonId), name: style.name, description: style.description, manufacturerUrl: style.manufacturerUrl, productCode: style.productCode, unitPriceCents: style.unitPriceCents, cut: style.cut, typeId: style.typeId, typeName: style.type.name, supportsArtwork: style.type.supportsArtwork, ...typeOptionsOf(style.type), personalization: personalizationOf(style), version: style.version, colors: style.colors.map(c => ({ id: c.id, name: c.name, hex: c.hex, position: c.position })), sizes: style.sizes.map(s => ({ id: s.id, label: s.label, position: s.position, priceCents: s.priceCents })), designs: style.designs.map(designView), backPhotoColorIds: backPhotoColorIds(style.colors,style.blankPhotos), artworkSwaps: style.artworkSwaps.map(swapView), colorPlacements: style.colors.flatMap(c => c.colorPlacements.map(p => ({ colorId: c.id, side: p.side }))), photos: style.blankPhotos.map(p => ({ colorId: p.colorId, side: p.side, assetId: p.assetId })), orderedColorIds: [...new Set(style.orderLines.map(l => l.colorId))], orderedSizeIds: [...new Set(style.orderLines.map(l => l.sizeId))], orderedDesignIds: [...new Set(style.orderLines.flatMap(l => l.designId ? [l.designId] : []))] };
}
function admin(ctx: RequestContext) { if (ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator access is required."); }
async function season(tx: DbTransaction, id: string) {
 parseCatalog(idSchema, id); const record = await tx.season.findUnique({ where: { id } });
 if (!record) throw new AppError("NOT_FOUND", 404, "Season not found."); return record;
}
/** A type without sizes or colors keeps exactly one of each on every item. */
function singleOptions(type: { name: string; hasSizes: boolean; hasColors: boolean }, sizes: number, colors: number) {
 if (!type.hasSizes && sizes > 1) throw new AppError("INVALID_SIZE", 422, `${type.name} merchandise has one size, so it can't have more.`, { sizes: "Keep one size." });
 if (!type.hasColors && colors > 1) throw new AppError("INVALID_COLOR", 422, `${type.name} merchandise has one version, so it can't have more colors.`, { colors: "Keep one color." });
}
async function merchType(tx: DbTransaction, id: string) {
 const type = await tx.merchType.findUnique({ where: { id } });
 if (!type) throw new AppError("INVALID_TYPE", 422, "Choose a merchandise type.", { typeId: "This merchandise type no longer exists." });
 return type;
}
/** Checks that each chosen artwork is in the gallery. */
async function galleryArtwork(tx: DbTransaction, input: DesignInput) {
 for (const id of [input.frontArtworkId, input.backArtworkId]) if (id && !await tx.artwork.findUnique({ where: { id } })) throw new AppError("INVALID_ARTWORK", 422, "Choose artwork from the gallery. It may have been deleted.");
}
function designData(input: DesignInput) { return { name: input.name, normalizedName: normalizedName(input.name), frontArtworkId: input.frontArtworkId, backArtworkId: input.backArtworkId }; }
async function uniqueDesignName(tx: DbTransaction, styleId: string, name: string, exceptId?: string) {
 if (await tx.design.findFirst({ where: { styleId, normalizedName: normalizedName(name), ...(exceptId ? { id: { not: exceptId } } : {}) } })) throw new AppError("INVALID_INPUT", 422, "Design names must be unique for this merchandise, ignoring case and spaces.", { name: "Choose a different design name." });
}
/** Checks every published season that offers the item is still ready. */
async function publishedCheck(tx: DbTransaction, styleId: string) { for (const id of await seasonsOfStyle(tx, styleId)) if ((await season(tx, id)).lifecycle === "PUBLISHED") await validateSeasonReadiness(tx, id); }
/** Whether a published season offers the item. */
async function inPublishedSeason(tx: DbTransaction, styleId: string) { return !!await tx.season.count({ where: { id: { in: await seasonsOfStyle(tx, styleId) }, lifecycle: "PUBLISHED" } }); }
/** A published season must keep offering at least one item. */
async function keepsOneItem(tx: DbTransaction, seasonId: string, styleId: string, styleName: string) {
 const parent = await season(tx, seasonId);
 if (parent.lifecycle === "PUBLISHED" && !await tx.merchandiseStyle.count({ where: { AND: [offeredIn(seasonId), { id: { not: styleId } }] } })) throw new AppError("LAST_PUBLISHED_STYLE", 409, `${parent.name} is published and ${styleName} is its only merchandise. A published season must keep at least one merchandise item.`);
}
/** A season design linked to an item that belongs to one season, which an every-season item can't offer. */
async function seasonOnlyDesign(tx: DbTransaction, styleId: string) {
 return tx.design.findFirst({ where: { styleId, seasonDesign: { seasonId: { not: null } } }, include: { seasonDesign: { include: { season: true } } } });
}
async function current(tx: DbTransaction, id: string, version: number) {
 parseCatalog(idSchema, id); parseCatalog(versionSchema, version);
 const style = await tx.merchandiseStyle.findUnique({ where: { id }, include });
 if (!style) throw new AppError("NOT_FOUND", 404, "Merchandise not found.");
 assertVersionWrite(style.version === version ? 1 : 0); return style;
}
async function bump(tx: DbTransaction, style: LoadedStyle) {
 assertVersionWrite((await tx.merchandiseStyle.updateMany({ where: { id: style.id, version: style.version }, data: { version: { increment: 1 } } })).count);
 await bumpSeasons(tx, await seasonsOfStyle(tx, style.id));
 return view(await tx.merchandiseStyle.findUniqueOrThrow({ where: { id: style.id }, include }));
}
export function createCatalogService(client: PrismaClient = db) {
 return {
  async getCatalog(ctx: RequestContext, seasonId: string): Promise<CatalogSnapshot> {
   admin(ctx); parseCatalog(idSchema, seasonId);
   return withTransaction(async tx => {
    await season(tx, seasonId);
    const styles = await tx.merchandiseStyle.findMany({ where: listedIn(seasonId), orderBy: [{ position: "asc" }, { id: "asc" }], include });
    return { styles: seasonItemsFirst(styles).map(view), groups: await groupsIn(tx, seasonId) };
   }, client);
  },
  async getStyle(ctx: RequestContext, id: string): Promise<CatalogStyle> {
   admin(ctx); parseCatalog(idSchema, id);
   const style = await client.merchandiseStyle.findUnique({ where: { id }, include });
   if (!style) throw new AppError("NOT_FOUND", 404, "Merchandise not found.");
   return view(style);
  },
  async createStyle(ctx: RequestContext, seasonId: string, raw: unknown): Promise<CatalogStyle> {
   admin(ctx); const input = parseCatalog(createStyleSchema, raw); validateColorNames(input.colors);
   return withTransaction(async tx => {
    const parent = await season(tx, seasonId), type = await merchType(tx, input.typeId);
    singleOptions(type, uniqueSizes(input.sizes).length, input.colors.length);
    // Sizes given by name alone that match a template size's name keep its own price.
    const templatePrices = new Map<string, number | null>();
    if (input.templateStyleId) {
     const template = await tx.merchandiseStyle.findUnique({ where: { id: input.templateStyleId }, include: { sizes: true } });
     if (!template || (template.seasonId !== seasonId && template.seasonId !== null)) throw new AppError("INVALID_TEMPLATE", 422, "Choose a template from this season.");
     for (const size of template.sizes) templatePrices.set(size.normalizedLabel, size.priceCents);
    }
    let designs: DesignInput[] = [];
    // Season designs the new item offers, linked after it is created.
    const seasonDesigns = input.seasonDesignIds?.length ? await tx.seasonDesign.findMany({ where: { id: { in: [...new Set(input.seasonDesignIds)] }, ...visibleIn(seasonId) } }) : [];
    if (seasonDesigns.length !== new Set(input.seasonDesignIds ?? []).size) throw new AppError("INVALID_DESIGN", 422, "A season design no longer exists. Reload and try again.");
    if (seasonDesigns.length && !type.supportsArtwork) throw new AppError("INVALID_DESIGN", 422, `${type.name} merchandise doesn't support artwork.`);
    // An every-season item can offer only all-seasons designs, which show in every season too.
    const seasonOnly = input.everySeason ? seasonDesigns.find(sd => sd.seasonId !== null) : undefined;
    if (seasonOnly) throw new AppError("INVALID_DESIGN", 422, `“${seasonOnly.name}” is a design for ${parent.name} only. Merchandise offered every season can offer only all-seasons designs.`);
    if (type.supportsArtwork) {
     designs = input.designs?.length || seasonDesigns.length ? input.designs ?? [] : [{ name: DEFAULT_DESIGN_NAME, frontArtworkId: null, backArtworkId: null }];
     if (designs.some(d => seasonDesigns.some(sd => sd.normalizedName === normalizedName(d.name)))) throw new AppError("INVALID_INPUT", 422, "An item's own design can't share a name with a season design it offers.");
     if (new Set(designs.map(d => normalizedName(d.name))).size !== designs.length) throw new AppError("INVALID_INPUT", 422, "Design names must be unique for this merchandise, ignoring case and spaces.");
     for (const design of designs) await galleryArtwork(tx, design);
    } else if (input.designs?.length) throw new AppError("INVALID_DESIGN", 422, `${type.name} merchandise doesn't support artwork.`);
    const photoSlots = new Set<string>();
    for (const photo of input.blankPhotos) {
     const slot = `${photo.colorPosition}:${photo.side}`, asset = await tx.asset.findUnique({ where: { id: photo.assetId } });
     if (photo.colorPosition >= input.colors.length || photoSlots.has(slot) || !asset || !["image/png", "image/jpeg"].includes(asset.mime)) throw new AppError("INVALID_IMAGE", 422, "Choose one stored product image per color and side.");
     photoSlots.add(slot);
    }
    const home = input.everySeason ? null : seasonId, seasons = input.everySeason ? await startingSeasons(tx, seasonId) : [seasonId];
    const last = await tx.merchandiseStyle.aggregate({ where: { seasonId: home }, _max: { position: true } });
    const style = await tx.merchandiseStyle.create({ data: { seasonId: home, name: input.name, description: input.description, manufacturerUrl: input.manufacturerUrl, productCode: input.productCode, unitPriceCents: input.unitPriceCents, cut: input.cut, typeId: input.typeId, ...personalizationData(input), position: (last._max.position ?? -1) + 1,
     colors: { create: input.colors.map((c, position) => ({ name: c.name, normalizedName: normalizedName(c.name), hex: c.hex, position })) },
     sizes: { create: uniqueSizes(input.sizes).map(({ label, priceCents }, position) => ({ label, normalizedLabel: normalizedName(label), position, priceCents: priceCents !== undefined ? priceCents : templatePrices.get(normalizedName(label)) ?? null })) },
     designs: { create: designs.map((design, position) => ({ ...designData(design), position })) },
     ...(input.everySeason ? { offeredSeasons: { create: seasons.map(id => ({ seasonId: id })) } } : {}),
    }, include });
    for (const photo of input.blankPhotos) {
     const color = style.colors.find(c => c.position === photo.colorPosition)!;
     await tx.blankPhoto.create({ data: { styleId: style.id, colorId: color.id, scopeKey: color.id, side: photo.side, assetId: photo.assetId } });
    }
    // Season designs come first, in the season's order, ahead of the item's own designs.
    for (const sd of seasonDesigns.sort((a, b) => a.position - b.position)) await offerSeasonDesign(tx, sd, style.id);
    if (seasonDesigns.length && designs.length) {
     const ordered = await tx.design.findMany({ where: { styleId: style.id }, orderBy: { position: "asc" } });
     const linkedFirst = [...ordered.filter(d => d.seasonDesignId), ...ordered.filter(d => !d.seasonDesignId)];
     for (const [position, d] of linkedFirst.entries()) await tx.design.update({ where: { id: d.id }, data: { position } });
    }
    if (parent.lifecycle === "PUBLISHED") await validateSeasonReadiness(tx, seasonId);
    await bumpSeasons(tx, seasons);
    return view(await tx.merchandiseStyle.findUniqueOrThrow({where:{id:style.id},include}));
   }, client);
  },
  async updateStyleDetails(ctx: RequestContext, id: string, version: number, raw: unknown): Promise<CatalogStyle> {
   admin(ctx); const input = parseCatalog(styleDetailsSchema, raw);
   return withTransaction(async tx => {
    const style = await current(tx, id, version);
    if (input.typeId && input.typeId !== style.typeId) {
     const type = await merchType(tx, input.typeId);
     // Artwork sets, placements and past orders depend on whether the type has artwork.
     if (type.supportsArtwork !== style.type.supportsArtwork) throw new AppError("INVALID_TYPE", 422, `Choose a type that ${style.type.supportsArtwork ? "supports" : "doesn't support"} artwork, like ${style.type.name}.`, { typeId: "Types with and without artwork can't be swapped." });
     singleOptions(type, style.sizes.length, style.colors.length);
     const grouped = await tx.merchGroupItem.findFirst({ where: { styleId: id }, include: { group: { include: { season: true } } } });
     if (grouped) throw new AppError("STYLE_GROUPED", 409, `${style.name} is in the group “${grouped.group.name}” in ${grouped.group.season.name}, and a group's items share one type. Take it out of the group first.`, { typeId: "Take it out of its group first." });
    }
    const { personalizable, personalizationLabel, personalizationMaxLength, personalizationRequired, personalizationPriceCents, ...details } = input;
    const personalization = personalizable === undefined ? {} : personalizationData({ personalizable, personalizationLabel: personalizationLabel ?? style.personalizationLabel, personalizationMaxLength: personalizationMaxLength ?? style.personalizationMaxLength, personalizationRequired: personalizationRequired ?? style.personalizationRequired, personalizationPriceCents: personalizationPriceCents === undefined ? style.personalizationPriceCents : personalizationPriceCents });
    await tx.merchandiseStyle.update({ where: { id }, data: { ...details, ...personalization } }); return bump(tx, style);
   }, client);
  },
  async updateStylePrice(ctx: RequestContext, id: string, version: number, cents: number): Promise<CatalogStyle> {
   admin(ctx); parseCatalog(centsSchema, cents);
   return withTransaction(async tx => { const style = await current(tx, id, version); await tx.merchandiseStyle.update({ where: { id }, data: { unitPriceCents: cents } }); return bump(tx, style); }, client);
  },
  async saveStyleColors(ctx: RequestContext, id: string, version: number, raw: unknown): Promise<CatalogStyle> {
   admin(ctx); const colors = parseCatalog(colorsSchema, raw); validateColorNames(colors);
   return withTransaction(async tx => {
    const style = await current(tx, id, version); singleOptions(style.type, 1, colors.length);
    for (const color of colors) if (color.id && !style.colors.some(c => c.id === color.id)) throw new AppError("INVALID_COLOR", 422, "A color no longer belongs to this merchandise.");
    const retained = new Set(colors.flatMap(c => c.id ? [c.id] : []));
    const removedColorIds = style.colors.filter(c => !retained.has(c.id)).map(c => c.id);
    if (style.orderLines.some(l => removedColorIds.includes(l.colorId))) throw new AppError("COLOR_IN_USE", 409, "A removed color is used by an order, including any cancelled order. Keep it on this merchandise.");
    // Cascade removes only these colors' scoped photo/placement rows. Shared assets
    // stay referenced safely; unreferenced-file cleanup is the later asset service.
    await tx.styleColor.deleteMany({ where: { styleId: id, id: { in: removedColorIds } } });
    // Stage normalized names so legal swaps do not trip the unique constraint.
    for (const color of style.colors.filter(c => retained.has(c.id))) await tx.styleColor.update({ where: { id: color.id }, data: { normalizedName: `staged:${randomUUID()}` } });
    for (const [position, color] of colors.entries()) {
     const data = { name: color.name, normalizedName: normalizedName(color.name), hex: color.hex, position };
     if (color.id) await tx.styleColor.update({ where: { id: color.id }, data });
     else await tx.styleColor.create({ data: { styleId: id, ...data } });
    }
    return { ...await bump(tx, style), removedColorIds };
   }, client);
  },
  /** Replaces one color's artwork swaps. Every design on the item shows the swapped artwork on that color. */
  async saveArtworkSwaps(ctx: RequestContext, id: string, version: number, raw: unknown): Promise<CatalogStyle> {
   admin(ctx); const input = parseCatalog(artworkSwapsSchema, raw);
   return withTransaction(async tx => {
    const style = await current(tx, id, version);
    if (!style.type.supportsArtwork) throw new AppError("INVALID_INPUT", 422, `${style.type.name} merchandise has no artwork to swap.`);
    if (!style.colors.some(c => c.id === input.colorId)) throw new AppError("INVALID_COLOR", 422, "The color does not belong to this merchandise.");
    const from = new Set<string>();
    for (const swap of input.swaps) {
     if (swap.fromArtworkId === swap.toArtworkId) throw new AppError("INVALID_INPUT", 422, "Choose different artwork to use instead.");
     if (from.has(swap.fromArtworkId)) throw new AppError("INVALID_INPUT", 422, "Each artwork can be swapped only once per color.");
     from.add(swap.fromArtworkId);
     for (const artworkId of [swap.fromArtworkId, swap.toArtworkId]) if (!await tx.artwork.findUnique({ where: { id: artworkId } })) throw new AppError("INVALID_ARTWORK", 422, "Choose artwork from the gallery. It may have been deleted.");
    }
    // A swap that stays keeps its placements, even when it changes the artwork shown instead.
    await tx.artworkSwap.deleteMany({ where: { styleId: id, colorId: input.colorId, fromArtworkId: { notIn: input.swaps.map(s => s.fromArtworkId) } } });
    for (const swap of input.swaps) await tx.artworkSwap.upsert({ where: { colorId_fromArtworkId: { colorId: input.colorId, fromArtworkId: swap.fromArtworkId } }, create: { styleId: id, colorId: input.colorId, fromArtworkId: swap.fromArtworkId, toArtworkId: swap.toArtworkId }, update: { toArtworkId: swap.toArtworkId } });
    return bump(tx, style);
   }, client);
  },
  async saveStyleSizes(ctx: RequestContext, id: string, version: number, raw: unknown): Promise<CatalogStyle> {
   admin(ctx); const sizes = parseCatalog(sizesSchema, raw); validateSizeLabels(sizes);
   return withTransaction(async tx => {
    const style = await current(tx, id, version); singleOptions(style.type, sizes.length, 1);
    for (const size of sizes) if (size.id && !style.sizes.some(s => s.id === size.id)) throw new AppError("INVALID_SIZE", 422, "A size no longer belongs to this merchandise.");
    const retained = new Set(sizes.flatMap(s => s.id ? [s.id] : []));
    const removedSizeIds = style.sizes.filter(s => !retained.has(s.id)).map(s => s.id);
    if (style.orderLines.some(l => removedSizeIds.includes(l.sizeId))) throw new AppError("SIZE_IN_USE", 409, "A removed size is used by an order, including any cancelled order. Keep it on this merchandise.");
    await tx.styleSize.deleteMany({ where: { styleId: id, id: { in: removedSizeIds } } });
    // Stage normalized labels so legal swaps do not trip the unique constraint.
    for (const size of style.sizes.filter(s => retained.has(s.id))) await tx.styleSize.update({ where: { id: size.id }, data: { normalizedLabel: `staged:${randomUUID()}` } });
    for (const [position, size] of sizes.entries()) {
     const data = { label: size.label, normalizedLabel: normalizedName(size.label), priceCents: size.priceCents, position };
     if (size.id) await tx.styleSize.update({ where: { id: size.id }, data });
     else await tx.styleSize.create({ data: { styleId: id, ...data } });
    }
    return bump(tx, style);
   }, client);
  },
  async createDesign(ctx: RequestContext, styleId: string, version: number, raw: unknown): Promise<CatalogStyle> {
   admin(ctx); const input = parseCatalog(designInputSchema, raw);
   return withTransaction(async tx => {
    const style = await current(tx, styleId, version);
    if (!style.type.supportsArtwork) throw new AppError("INVALID_DESIGN", 422, `${style.type.name} merchandise doesn't support artwork.`);
    await uniqueDesignName(tx, styleId, input.name); await galleryArtwork(tx, input);
    if (style.designs.length >= 100) throw new AppError("INVALID_INPUT", 422, "An item can offer at most 100 designs.");
    await tx.design.create({ data: { styleId, ...designData(input), position: (style.designs.at(-1)?.position ?? -1) + 1 } });
    await publishedCheck(tx, style.id); return bump(tx, style);
   }, client);
  },
  async updateDesign(ctx: RequestContext, id: string, version: number, raw: unknown): Promise<CatalogStyle> {
   admin(ctx); parseCatalog(idSchema, id); parseCatalog(versionSchema, version); const input = parseCatalog(designInputSchema, raw);
   return withTransaction(async tx => {
    const design = await tx.design.findUnique({ where: { id } }); if (!design) throw new AppError("NOT_FOUND", 404, "Design not found.");
    if (design.seasonDesignId) throw new AppError("SEASON_DESIGN", 409, "This is a season design. Change it under Merchandise › Designs so every item that offers it stays the same.");
    await uniqueDesignName(tx, design.styleId, input.name, id); await galleryArtwork(tx, input);
    assertVersionWrite((await tx.design.updateMany({ where: { id, version }, data: { ...designData(input), version: { increment: 1 } } })).count);
    const style = await tx.merchandiseStyle.findUniqueOrThrow({ where: { id: design.styleId }, include });
    await publishedCheck(tx, style.id); return bump(tx, style);
   }, client);
  },
  async deleteDesign(ctx: RequestContext, id: string, version: number): Promise<CatalogStyle> {
   admin(ctx); parseCatalog(idSchema, id); parseCatalog(versionSchema, version);
   return withTransaction(async tx => {
    const design = await tx.design.findUnique({ where: { id } }); if (!design) throw new AppError("NOT_FOUND", 404, "Design not found.");
    const style = await tx.merchandiseStyle.findUniqueOrThrow({ where: { id: design.styleId }, include });
    if (style.designs.length <= 1) throw new AppError("LAST_DESIGN", 409, "Keep at least one design on this merchandise.");
    if (await tx.orderLine.count({ where: { designId: id } })) throw new AppError("DESIGN_IN_USE", 409, "This design is used by an order, including any cancelled order, and cannot be deleted.");
    // Placements for the design cascade; its gallery artwork stays in the gallery.
    assertVersionWrite((await tx.design.deleteMany({ where: { id, version } })).count);
    await publishedCheck(tx, style.id); return { ...await bump(tx, style), removedDesignIds: [id] };
   }, client);
  },
  /** Turns one season design on or off for this item. */
  async setSeasonDesignOffered(ctx: RequestContext, styleId: string, seasonDesignId: string, offered: boolean): Promise<CatalogStyle> {
   admin(ctx); parseCatalog(idSchema, styleId); parseCatalog(idSchema, seasonDesignId);
   return withTransaction(async tx => {
    const sd = await tx.seasonDesign.findUnique({ where: { id: seasonDesignId } }); if (!sd) throw new AppError("NOT_FOUND", 404, "Design not found.");
    const before = await tx.design.findFirst({ where: { styleId, seasonDesignId } });
    await (offered ? offerSeasonDesign : withdrawSeasonDesign)(tx, sd, styleId);
    // The item's seasons: an all-seasons design has none of its own.
    await publishedCheck(tx, styleId); await bumpSeasons(tx, await seasonsOfStyle(tx, styleId));
    const style = view(await tx.merchandiseStyle.findUniqueOrThrow({ where: { id: styleId }, include }));
    return !offered && before ? { ...style, removedDesignIds: [before.id] } : style;
   }, client);
  },
  /** Removes one product photo (colorId null: the photo shared by every color). */
  async removeBlankPhoto(ctx: RequestContext, id: string, version: number, colorId: string | null, side: "front" | "back"): Promise<CatalogStyle> {
   admin(ctx); if (colorId !== null) parseCatalog(idSchema, colorId);
   return withTransaction(async tx => {
    const style = await current(tx, id, version);
    if (colorId && !style.colors.some(c => c.id === colorId)) throw new AppError("INVALID_COLOR", 422, "The color does not belong to this merchandise.");
    if (side === "front" && await inPublishedSeason(tx, id)) throw new AppError("PHOTO_REQUIRED", 409, "A published season needs a front photo for every color. Upload a new photo to replace this one.");
    await tx.blankPhoto.deleteMany({ where: { styleId: id, side, scopeKey: colorId ?? "all" } });
    await publishedCheck(tx, style.id); return bump(tx, style);
   }, client);
  },
  /**
   * Turns "Offer every season" on or off. On: the item leaves its season and is offered in
   * the season being viewed, every draft season and each new season. Off: it belongs to the
   * season being viewed only, unless another season has orders for it.
   */
  async setEverySeason(ctx: RequestContext, id: string, version: number, everySeason: boolean, seasonId: string): Promise<CatalogStyle> {
   admin(ctx); parseCatalog(idSchema, seasonId);
   return withTransaction(async tx => {
    const style = await current(tx, id, version), viewing = await season(tx, seasonId), before = await seasonsOfStyle(tx, id);
    if (everySeason === (style.seasonId === null)) return view(style);
    if (everySeason) {
     if (style.seasonId !== seasonId) throw new AppError("INVALID_INPUT", 422, "Open this merchandise from its own season to offer it every season.");
     const linked = await seasonOnlyDesign(tx, id);
     if (linked) throw new AppError("INVALID_DESIGN", 409, `${style.name} offers “${linked.name}”, a design for ${linked.seasonDesign?.season?.name ?? "one season"} only. Turn on “Use in all seasons” for that design under Designs, or stop offering it on ${style.name}, first.`);
     const last = await tx.merchandiseStyle.aggregate({ where: { seasonId: null }, _max: { position: true } });
     await tx.merchandiseStyle.update({ where: { id }, data: { seasonId: null, position: (last._max.position ?? -1) + 1, offeredSeasons: { create: (await startingSeasons(tx, seasonId)).map(s => ({ seasonId: s })) } } });
    } else {
     const elsewhere = await tx.order.findFirst({ where: { seasonId: { not: seasonId }, lines: { some: { styleId: id } } }, include: { season: true } });
     if (elsewhere) throw new AppError("STYLE_IN_USE", 409, `${elsewhere.season.name} has orders for ${style.name}, so it stays an every-season item. Uncheck seasons to skip it there instead.`);
     for (const other of before.filter(s => s !== seasonId)) await keepsOneItem(tx, other, id, style.name);
     const last = await tx.merchandiseStyle.aggregate({ where: { seasonId }, _max: { position: true } });
     await tx.styleSeason.deleteMany({ where: { styleId: id } });
     // The item leaves the other seasons, so it leaves their groups too.
     await tx.merchGroupItem.deleteMany({ where: { styleId: id, seasonId: { not: seasonId } } });
     await tx.merchGroupColor.deleteMany({ where: { color: { styleId: id }, group: { seasonId: { not: seasonId } } } });
     await dropSmallGroups(tx, (await tx.season.findMany({ where: { id: { not: seasonId } }, select: { id: true } })).map(s => s.id));
     await tx.merchandiseStyle.update({ where: { id }, data: { seasonId, position: (last._max.position ?? -1) + 1 } });
    }
    if (viewing.lifecycle === "PUBLISHED") await validateSeasonReadiness(tx, seasonId);
    await bumpSeasons(tx, before);
    return bump(tx, style);
   }, client);
  },
  /** Offers an every-season item in one season, or skips it there. Orders already placed stay. */
  async setSeasonOffered(ctx: RequestContext, id: string, version: number, seasonId: string, offered: boolean): Promise<CatalogStyle> {
   admin(ctx); parseCatalog(idSchema, seasonId);
   return withTransaction(async tx => {
    const style = await current(tx, id, version), target = await season(tx, seasonId);
    if (style.seasonId !== null) throw new AppError("INVALID_INPUT", 422, `${style.name} belongs to one season. Turn on “Offer every season” first.`);
    if (offered === style.offeredSeasons.some(s => s.seasonId === seasonId)) return view(style);
    if (offered) {
     await tx.styleSeason.create({ data: { styleId: id, seasonId } });
     if (target.lifecycle === "PUBLISHED") await validateSeasonReadiness(tx, seasonId);
    } else {
     await keepsOneItem(tx, seasonId, id, style.name);
     await tx.styleSeason.delete({ where: { styleId_seasonId: { styleId: id, seasonId } } });
    }
    await bumpSeasons(tx, [seasonId]);
    return bump(tx, style);
   }, client);
  },
  async deleteStyle(ctx: RequestContext, id: string, version: number): Promise<void> {
   admin(ctx); return withTransaction(async tx => {
    const style = await current(tx, id, version);
    if (style.orderLines.length) throw new AppError("STYLE_IN_USE", 409, "This merchandise is used by an order, including any cancelled order, and cannot be deleted.");
    const seasons = await seasonsOfStyle(tx, id), groupSeasons = (await tx.merchGroupItem.findMany({ where: { styleId: id }, select: { seasonId: true } })).map(g => g.seasonId);
    for (const seasonId of seasons) await keepsOneItem(tx, seasonId, id, style.name);
    assertVersionWrite((await tx.merchandiseStyle.deleteMany({ where: { id, version } })).count);
    await dropSmallGroups(tx, groupSeasons);
    await bumpSeasons(tx, seasons);
   }, client);
  },
 };
}
export const createStyle = (ctx: RequestContext, seasonId: string, input: CreateStyleInput) => createCatalogService().createStyle(ctx, seasonId, input);
export const updateStylePrice = (ctx: RequestContext, id: string, version: number, cents: number) => createCatalogService().updateStylePrice(ctx, id, version, cents);
export const saveStyleSizes = (ctx: RequestContext, id: string, version: number, sizes: SizeInput[]) => createCatalogService().saveStyleSizes(ctx, id, version, sizes);
export const saveStyleColors = (ctx: RequestContext, id: string, version: number, colors: ColorInput[]) => createCatalogService().saveStyleColors(ctx, id, version, colors);
export const deleteStyle = (ctx: RequestContext, id: string, version: number) => createCatalogService().deleteStyle(ctx, id, version);
