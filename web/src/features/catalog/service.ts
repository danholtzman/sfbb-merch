import { randomUUID } from "node:crypto";
import type { PrismaClient, Prisma } from "../../generated/prisma/client";
import type { RequestContext, StyleView } from "../../domain/types";
import { db, withTransaction, assertVersionWrite, type DbTransaction } from "../../server/db";
import { AppError } from "../../domain/errors";
import { centsSchema, idSchema, versionSchema, normalizedName } from "../../domain/schemas";
import { validateSeasonReadiness } from "../seasons/service";
import { colorsSchema, sizesSchema, validateSizeLabels, type SizeInput, createStyleSchema, designInputSchema, styleDetailsSchema, parseCatalog, uniqueSizes, validateColorNames, type ColorInput, type CreateStyleInput, type DesignInput } from "./colors";
import { designInclude, designView, DEFAULT_DESIGN_NAME } from "../artwork/designs";
import { backPhotoColorIds } from "../artwork/photo-sides";
import { personalizationData, personalizationOf } from "../merch-types/personalization";
import { typeOptionsOf } from "../merch-types/options";
const include = { type: true, colors: { orderBy: { position: "asc" } }, sizes: { orderBy: { position: "asc" } }, designs: designInclude, orderLines: { select: { colorId: true, designId: true, sizeId: true } }, blankPhotos: { select: { side: true, colorId: true, assetId: true } } } as const;
type LoadedStyle = Prisma.MerchandiseStyleGetPayload<{ include: typeof include }>;
/** A product photo: colorId null applies to every color. */
export type StylePhoto = { colorId: string | null; side: "front" | "back"; assetId: string };
export type CatalogStyle = StyleView & { productCode: string; photos: StylePhoto[]; orderedColorIds: string[]; orderedSizeIds: string[]; orderedDesignIds: string[]; removedColorIds?: string[]; removedDesignIds?: string[] };
export type CatalogSnapshot = { styles: CatalogStyle[] };
function view(style: LoadedStyle): CatalogStyle {
 return { id: style.id, seasonId: style.seasonId, name: style.name, description: style.description, manufacturerUrl: style.manufacturerUrl, productCode: style.productCode, unitPriceCents: style.unitPriceCents, cut: style.cut, typeId: style.typeId, typeName: style.type.name, supportsArtwork: style.type.supportsArtwork, ...typeOptionsOf(style.type), personalization: personalizationOf(style), version: style.version, colors: style.colors.map(c => ({ id: c.id, name: c.name, hex: c.hex, position: c.position })), sizes: style.sizes.map(s => ({ id: s.id, label: s.label, position: s.position, priceCents: s.priceCents })), designs: style.designs.map(designView), backPhotoColorIds: backPhotoColorIds(style.colors,style.blankPhotos), photos: style.blankPhotos.map(p => ({ colorId: p.colorId, side: p.side, assetId: p.assetId })), orderedColorIds: [...new Set(style.orderLines.map(l => l.colorId))], orderedSizeIds: [...new Set(style.orderLines.map(l => l.sizeId))], orderedDesignIds: [...new Set(style.orderLines.flatMap(l => l.designId ? [l.designId] : []))] };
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
async function publishedCheck(tx: DbTransaction, seasonId: string) { if ((await season(tx, seasonId)).lifecycle === "PUBLISHED") await validateSeasonReadiness(tx, seasonId); }
async function current(tx: DbTransaction, id: string, version: number) {
 parseCatalog(idSchema, id); parseCatalog(versionSchema, version);
 const style = await tx.merchandiseStyle.findUnique({ where: { id }, include });
 if (!style) throw new AppError("NOT_FOUND", 404, "Merchandise not found.");
 assertVersionWrite(style.version === version ? 1 : 0); return style;
}
async function bump(tx: DbTransaction, style: LoadedStyle) {
 assertVersionWrite((await tx.merchandiseStyle.updateMany({ where: { id: style.id, version: style.version }, data: { version: { increment: 1 } } })).count);
 await tx.season.update({ where: { id: style.seasonId }, data: { version: { increment: 1 } } });
 return view(await tx.merchandiseStyle.findUniqueOrThrow({ where: { id: style.id }, include }));
}
export function createCatalogService(client: PrismaClient = db) {
 return {
  async getCatalog(ctx: RequestContext, seasonId: string): Promise<CatalogSnapshot> {
   admin(ctx); parseCatalog(idSchema, seasonId);
   return withTransaction(async tx => {
    await season(tx, seasonId);
    const styles = await tx.merchandiseStyle.findMany({ where: { seasonId }, orderBy: [{ position: "asc" }, { id: "asc" }], include });
    return { styles: styles.map(view) };
   }, client);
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
     if (!template || template.seasonId !== seasonId) throw new AppError("INVALID_TEMPLATE", 422, "Choose a template from this season.");
     for (const size of template.sizes) templatePrices.set(size.normalizedLabel, size.priceCents);
    }
    let designs: DesignInput[] = [];
    if (type.supportsArtwork) {
     designs = input.designs?.length ? input.designs : [{ name: DEFAULT_DESIGN_NAME, frontArtworkId: null, backArtworkId: null }];
     if (new Set(designs.map(d => normalizedName(d.name))).size !== designs.length) throw new AppError("INVALID_INPUT", 422, "Design names must be unique for this merchandise, ignoring case and spaces.");
     for (const design of designs) await galleryArtwork(tx, design);
    } else if (input.designs?.length) throw new AppError("INVALID_DESIGN", 422, `${type.name} merchandise doesn't support artwork.`);
    const photoSlots = new Set<string>();
    for (const photo of input.blankPhotos) {
     const slot = `${photo.colorPosition}:${photo.side}`, asset = await tx.asset.findUnique({ where: { id: photo.assetId } });
     if (photo.colorPosition >= input.colors.length || photoSlots.has(slot) || !asset || !["image/png", "image/jpeg"].includes(asset.mime)) throw new AppError("INVALID_IMAGE", 422, "Choose one stored product image per color and side.");
     photoSlots.add(slot);
    }
    const last = await tx.merchandiseStyle.aggregate({ where: { seasonId }, _max: { position: true } });
    const style = await tx.merchandiseStyle.create({ data: { seasonId, name: input.name, description: input.description, manufacturerUrl: input.manufacturerUrl, productCode: input.productCode, unitPriceCents: input.unitPriceCents, cut: input.cut, typeId: input.typeId, ...personalizationData(input), position: (last._max.position ?? -1) + 1,
     colors: { create: input.colors.map((c, position) => ({ name: c.name, normalizedName: normalizedName(c.name), hex: c.hex, position })) },
     sizes: { create: uniqueSizes(input.sizes).map(({ label, priceCents }, position) => ({ label, normalizedLabel: normalizedName(label), position, priceCents: priceCents !== undefined ? priceCents : templatePrices.get(normalizedName(label)) ?? null })) },
     designs: { create: designs.map((design, position) => ({ ...designData(design), position })) },
    }, include });
    for (const photo of input.blankPhotos) {
     const color = style.colors.find(c => c.position === photo.colorPosition)!;
     await tx.blankPhoto.create({ data: { styleId: style.id, colorId: color.id, scopeKey: color.id, side: photo.side, assetId: photo.assetId } });
    }
    if (parent.lifecycle === "PUBLISHED") await validateSeasonReadiness(tx, seasonId);
    await tx.season.update({ where: { id: seasonId }, data: { version: { increment: 1 } } });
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
    }
    const { personalizable, personalizationLabel, personalizationMaxLength, personalizationRequired, ...details } = input;
    const personalization = personalizable === undefined ? {} : personalizationData({ personalizable, personalizationLabel: personalizationLabel ?? style.personalizationLabel, personalizationMaxLength: personalizationMaxLength ?? style.personalizationMaxLength, personalizationRequired: personalizationRequired ?? style.personalizationRequired });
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
    await publishedCheck(tx, style.seasonId); return bump(tx, style);
   }, client);
  },
  async updateDesign(ctx: RequestContext, id: string, version: number, raw: unknown): Promise<CatalogStyle> {
   admin(ctx); parseCatalog(idSchema, id); parseCatalog(versionSchema, version); const input = parseCatalog(designInputSchema, raw);
   return withTransaction(async tx => {
    const design = await tx.design.findUnique({ where: { id } }); if (!design) throw new AppError("NOT_FOUND", 404, "Design not found.");
    await uniqueDesignName(tx, design.styleId, input.name, id); await galleryArtwork(tx, input);
    assertVersionWrite((await tx.design.updateMany({ where: { id, version }, data: { ...designData(input), version: { increment: 1 } } })).count);
    const style = await tx.merchandiseStyle.findUniqueOrThrow({ where: { id: design.styleId }, include });
    await publishedCheck(tx, style.seasonId); return bump(tx, style);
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
    await publishedCheck(tx, style.seasonId); return { ...await bump(tx, style), removedDesignIds: [id] };
   }, client);
  },
  /** Removes one product photo (colorId null: the photo shared by every color). */
  async removeBlankPhoto(ctx: RequestContext, id: string, version: number, colorId: string | null, side: "front" | "back"): Promise<CatalogStyle> {
   admin(ctx); if (colorId !== null) parseCatalog(idSchema, colorId);
   return withTransaction(async tx => {
    const style = await current(tx, id, version);
    if (colorId && !style.colors.some(c => c.id === colorId)) throw new AppError("INVALID_COLOR", 422, "The color does not belong to this merchandise.");
    if (side === "front" && (await season(tx, style.seasonId)).lifecycle === "PUBLISHED") throw new AppError("PHOTO_REQUIRED", 409, "A published season needs a front photo for every color. Upload a new photo to replace this one.");
    await tx.blankPhoto.deleteMany({ where: { styleId: id, side, scopeKey: colorId ?? "all" } });
    await publishedCheck(tx, style.seasonId); return bump(tx, style);
   }, client);
  },
  async deleteStyle(ctx: RequestContext, id: string, version: number): Promise<void> {
   admin(ctx); return withTransaction(async tx => {
    const style = await current(tx, id, version);
    if (style.orderLines.length) throw new AppError("STYLE_IN_USE", 409, "This merchandise is used by an order, including any cancelled order, and cannot be deleted.");
    if ((await season(tx, style.seasonId)).lifecycle === "PUBLISHED" && await tx.merchandiseStyle.count({ where: { seasonId: style.seasonId } }) <= 1) throw new AppError("LAST_PUBLISHED_STYLE", 409, "A published season must keep at least one merchandise item.");
    assertVersionWrite((await tx.merchandiseStyle.deleteMany({ where: { id, version } })).count);
    await tx.season.update({ where: { id: style.seasonId }, data: { version: { increment: 1 } } });
   }, client);
  },
 };
}
export const createStyle = (ctx: RequestContext, seasonId: string, input: CreateStyleInput) => createCatalogService().createStyle(ctx, seasonId, input);
export const updateStylePrice = (ctx: RequestContext, id: string, version: number, cents: number) => createCatalogService().updateStylePrice(ctx, id, version, cents);
export const saveStyleSizes = (ctx: RequestContext, id: string, version: number, sizes: SizeInput[]) => createCatalogService().saveStyleSizes(ctx, id, version, sizes);
export const saveStyleColors = (ctx: RequestContext, id: string, version: number, colors: ColorInput[]) => createCatalogService().saveStyleColors(ctx, id, version, colors);
export const deleteStyle = (ctx: RequestContext, id: string, version: number) => createCatalogService().deleteStyle(ctx, id, version);
