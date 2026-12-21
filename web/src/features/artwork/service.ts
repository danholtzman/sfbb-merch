import { z } from "zod";
import type { PrismaClient, Prisma } from "../../generated/prisma/client";
import type { RequestContext, Side, PlacementValues, ArtworkView } from "../../domain/types";
import { db, withTransaction, assertVersionWrite, type DbTransaction } from "../../server/db";
import { AppError } from "../../domain/errors";
import { idSchema, sideSchema, versionSchema, placementSchema } from "../../domain/schemas";
import { parseCatalog } from "../catalog/colors";
import { resolvePlacement, type CompositeSpec, type PlacementEditorData } from "./composite";
import { assetUrl } from "./assets";
import { bumpSeasons, seasonsOfStyle } from "../catalog/every-season";
function admin(ctx: RequestContext) { if (ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator access is required."); }
async function styleColor(tx: DbTransaction, styleId: string, colorId: string | null) {
 parseCatalog(idSchema, styleId); if (colorId) parseCatalog(idSchema, colorId);
 const style = await tx.merchandiseStyle.findUnique({ where: { id: styleId } }); if (!style) throw new AppError("NOT_FOUND", 404, "Merchandise not found.");
 if (colorId && !await tx.styleColor.findFirst({ where: { id: colorId, styleId } })) throw new AppError("INVALID_COLOR", 422, "The color does not belong to this merchandise."); return style;
}
/** Bumps the version of each season that offers the item. */
async function styleSeasonsChanged(tx: DbTransaction, styleId: string) { await bumpSeasons(tx, await seasonsOfStyle(tx, styleId)); }
/** The color's swap for an artwork, with the swap's placement on one side. */
export async function swapOnColor(tx: DbTransaction, colorId: string, artwork: { id: string } | null, side: Side) {
 if (!artwork) return null;
 return tx.artworkSwap.findUnique({ where: { colorId_fromArtworkId: { colorId, fromArtworkId: artwork.id } }, include: { toArtwork: true, fromArtwork: true, placements: { where: { side } } } });
}
const valuesOf = (p: { x: number; y: number; width: number; rotation: number }) => ({ x: p.x, y: p.y, width: p.width, rotation: p.rotation });
// A null design composes the blank product alone, for merchandise without artwork and blank-photo previews.
async function compose(tx: DbTransaction, styleId: string, designId: string | null, colorId: string, side: Side): Promise<PlacementEditorData> {
 parseCatalog(sideSchema,side); if(designId!==null)parseCatalog(idSchema,designId); parseCatalog(idSchema,colorId);
 const style=await styleColor(tx,styleId,colorId), color=await tx.styleColor.findUniqueOrThrow({where:{id:colorId}});
 const design=designId===null ? null : await tx.design.findFirst({where:{id:designId,styleId},include:{frontArtwork:true,backArtwork:true}});
 if(designId!==null && !design)throw new AppError("INVALID_DESIGN",422,"The design is not available for this merchandise.");
 const photos=await tx.blankPhoto.findMany({where:{styleId,side,scopeKey:{in:["all",colorId]}}}), placements=designId===null ? [] : await tx.placement.findMany({where:{styleId,designId,side,scopeKey:{in:["all",colorId]}}});
 const artwork=!design ? null : side==="front" ? design.frontArtwork : design.backArtwork, swap=await swapOnColor(tx,colorId,artwork,side), swapPlacement=swap?.placements[0] ?? null;
 const colorWide=await tx.colorPlacement.findUnique({where:{colorId_side:{colorId,side}}});
 const blank=photos.find(p=>p.colorId===colorId) ?? photos.find(p=>p.colorId===null), shared=placements.find(p=>p.colorId===null), override=placements.find(p=>p.colorId===colorId), artworkId=swap?.toArtwork.assetId ?? artwork?.assetId ?? null;
 const stored=(p:{version:number;x:number;y:number;width:number;rotation:number} | null | undefined)=>p ? {version:p.version,values:valuesOf(p)} : null;
 return {spec:{blankUrl:blank ? assetUrl(blank.assetId) : null,artworkUrl:artworkId ? assetUrl(artworkId) : null,cut:style.cut,color:color.hex,side,placement:resolvePlacement(shared ? valuesOf(shared) : null,override ? valuesOf(override) : null,swapPlacement && valuesOf(swapPlacement),colorWide && valuesOf(colorWide))},shared:stored(shared),override:stored(override),colorWide:stored(colorWide),swap:swap ? {id:swap.id,fromName:swap.fromArtwork.name,toName:swap.toArtwork.name,placement:stored(swapPlacement)} : null};
}
const styleSeasons = { include: { style: { include: { season: true, offeredSeasons: { include: { season: true } } } } } } as const;
const artworkInclude = { asset: true, frontDesigns: styleSeasons, backDesigns: styleSeasons } as const;
type LoadedArtwork = Prisma.ArtworkGetPayload<{ include: typeof artworkInclude }>;
function artworkView(artwork: LoadedArtwork): ArtworkView {
 const usage = (["front", "back"] as const).flatMap(side => (side === "front" ? artwork.frontDesigns : artwork.backDesigns).flatMap(d => (d.style.season ? [d.style.season] : d.style.offeredSeasons.map(o => o.season)).map(season => ({ seasonId: season.id, seasonName: season.name, published: season.lifecycle === "PUBLISHED", styleId: d.styleId, styleName: d.style.name, designId: d.id, designName: d.name, side }))));
 return { id: artwork.id, name: artwork.name, assetId: artwork.assetId, url: assetUrl(artwork.assetId), width: artwork.asset.width, height: artwork.asset.height, createdAt: artwork.createdAt.toISOString(), usage };
}
/** A gallery label from an uploaded file name: no extension, no control characters, at most 60 characters. */
export function artworkName(raw: string | null | undefined): string {
 const printable = [...(raw ?? "")].map(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c).join("");
 const name = printable.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim();
 return name || "Artwork";
}
export function createArtworkService(client: PrismaClient = db) { return {
 async getPlacementEditor(ctx: RequestContext, style: string, design: string, color: string, side: Side): Promise<PlacementEditorData> { admin(ctx); parseCatalog(idSchema,design); return withTransaction(tx=>compose(tx,style,design,color,side),client); },
 async listArtwork(ctx: RequestContext): Promise<ArtworkView[]> {
  admin(ctx); return (await client.artwork.findMany({ orderBy: [{ createdAt: "desc" }, { id: "asc" }], include: artworkInclude })).map(artworkView);
 },
 async addArtwork(ctx: RequestContext, assetId: string, rawName: string): Promise<ArtworkView> {
  admin(ctx); parseCatalog(idSchema, assetId); const name = parseCatalog(z.string().trim().min(1).max(60), rawName);
  return withTransaction(async tx => {
   const asset = await tx.asset.findUnique({ where: { id: assetId } });
   if (!asset || asset.mime !== "image/png") throw new AppError("INVALID_IMAGE", 422, "Artwork must be a stored PNG.");
   return artworkView(await tx.artwork.create({ data: { name, assetId }, include: artworkInclude }));
  }, client);
 },
 async renameArtwork(ctx: RequestContext, id: string, rawName: string): Promise<ArtworkView> {
  admin(ctx); parseCatalog(idSchema, id); const name = parseCatalog(z.string().trim().min(1).max(60), rawName);
  return withTransaction(async tx => {
   if (!await tx.artwork.findUnique({ where: { id } })) throw new AppError("NOT_FOUND", 404, "Artwork not found.");
   return artworkView(await tx.artwork.update({ where: { id }, data: { name }, include: artworkInclude }));
  }, client);
 },
 /** Removes artwork from the gallery and from every design using it. Published seasons must keep their front artwork. */
 async deleteArtwork(ctx: RequestContext, id: string): Promise<{ deletedArtworkId: string; designIds: string[] }> {
  admin(ctx); parseCatalog(idSchema, id);
  return withTransaction(async tx => {
   const artwork = await tx.artwork.findUnique({ where: { id }, include: artworkInclude });
   if (!artwork) throw new AppError("NOT_FOUND", 404, "Artwork not found.");
   const usage = artworkView(artwork).usage, blocking = usage.find(u => u.side === "front" && u.published);
   if (blocking) throw new AppError("ARTWORK_IN_USE", 409, `This is the front artwork of “${blocking.designName}” on ${blocking.styleName} in the published season “${blocking.seasonName}”. Choose different front artwork there before deleting it.`);
   for (const use of usage) {
    await tx.design.update({ where: { id: use.designId }, data: { [use.side === "front" ? "frontArtworkId" : "backArtworkId"]: null, version: { increment: 1 } } });
    await tx.merchandiseStyle.update({ where: { id: use.styleId }, data: { version: { increment: 1 } } });
   }
   await bumpSeasons(tx, usage.map(u => u.seasonId));
   await tx.artwork.delete({ where: { id } });
   // The image file stays until the explicit asset cleanup removes unreferenced files.
   return { deletedArtworkId: id, designIds: [...new Set(usage.map(u => u.designId))] };
  }, client);
 },
 async setBlankPhoto(ctx: RequestContext, styleId: string, colorId: string | null, side: Side, assetId: string, expectedVersion?: number): Promise<void> {
  admin(ctx); parseCatalog(sideSchema, side); parseCatalog(idSchema, assetId);
  return withTransaction(async tx => {
   const style = await styleColor(tx, styleId, colorId);
   if (expectedVersion !== undefined) { parseCatalog(versionSchema, expectedVersion); assertVersionWrite(style.version === expectedVersion ? 1 : 0); }
   if (!await tx.asset.findUnique({ where: { id: assetId } })) throw new AppError("INVALID_IMAGE", 422, "Choose a stored blank product image.");
   const scopeKey = colorId ?? "all";
   await tx.blankPhoto.upsert({ where: { styleId_side_scopeKey: { styleId, side, scopeKey } }, create: { styleId, colorId, side, scopeKey, assetId }, update: { assetId, version: { increment: 1 } } });
   await tx.merchandiseStyle.update({ where: { id: styleId }, data: { version: { increment: 1 } } }); await styleSeasonsChanged(tx, styleId);
  }, client);
 },
 async savePlacement(ctx: RequestContext, styleId: string, designId: string, side: Side, colorId: string | null, values: PlacementValues, expectedVersion?: number | null, allDesigns = false): Promise<void> {
  admin(ctx); parseCatalog(sideSchema, side); parseCatalog(idSchema, designId); const input = parseCatalog(placementSchema, values);
  return withTransaction(async tx => {
   await styleColor(tx, styleId, colorId);
   if (!await tx.design.findFirst({ where: { id: designId, styleId } })) throw new AppError("INVALID_DESIGN", 422, "The design is not available for this merchandise.");
   const scopeKey = colorId ?? "all";
   if (expectedVersion !== undefined) {
    if (expectedVersion !== null) parseCatalog(versionSchema,expectedVersion);
    const saved=await tx.placement.findUnique({where:{styleId_designId_side_scopeKey:{styleId,designId,side,scopeKey}}});
    assertVersionWrite((expectedVersion===null ? saved===null : saved?.version===expectedVersion) ? 1 : 0);
   }
   // With allDesigns, every design of this merchandise gets the same placement for this side and scope.
   // The version check above still guards the design being edited; the others are overwritten.
   const designIds = allDesigns ? (await tx.design.findMany({ where: { styleId }, select: { id: true } })).map(d => d.id) : [designId];
   for (const id of designIds) await tx.placement.upsert({ where: { styleId_designId_side_scopeKey: { styleId, designId: id, side, scopeKey } }, create: { styleId, designId: id, side, colorId, scopeKey, ...input }, update: { ...input, version: { increment: 1 } } });
  }, client);
 },
 /** Saves where a color's swapped artwork sits on one side, on every design of the item that shows it there. */
 async saveSwapPlacement(ctx: RequestContext, styleId: string, swapId: string, side: Side, values: PlacementValues, expectedVersion?: number | null): Promise<void> {
  admin(ctx); parseCatalog(sideSchema, side); parseCatalog(idSchema, styleId); parseCatalog(idSchema, swapId); const input = parseCatalog(placementSchema, values);
  return withTransaction(async tx => {
   const swap = await tx.artworkSwap.findFirst({ where: { id: swapId, styleId } });
   if (!swap) throw new AppError("NOT_FOUND", 404, "This artwork swap was removed. Close and reopen the editor.");
   if (expectedVersion !== undefined) {
    if (expectedVersion !== null) parseCatalog(versionSchema, expectedVersion);
    const saved = await tx.swapPlacement.findUnique({ where: { swapId_side: { swapId, side } } });
    assertVersionWrite((expectedVersion === null ? saved === null : saved?.version === expectedVersion) ? 1 : 0);
   }
   await tx.swapPlacement.upsert({ where: { swapId_side: { swapId, side } }, create: { swapId, side, ...input }, update: { ...input, version: { increment: 1 } } });
  }, client);
 },
 /** Saves where artwork sits on one side of one color, on every design of the item. */
 async saveColorPlacement(ctx: RequestContext, styleId: string, colorId: string, side: Side, values: PlacementValues, expectedVersion?: number | null): Promise<void> {
  admin(ctx); parseCatalog(sideSchema, side); const input = parseCatalog(placementSchema, values);
  return withTransaction(async tx => {
   await styleColor(tx, styleId, colorId);
   if (expectedVersion !== undefined) {
    if (expectedVersion !== null) parseCatalog(versionSchema, expectedVersion);
    const saved = await tx.colorPlacement.findUnique({ where: { colorId_side: { colorId, side } } });
    assertVersionWrite((expectedVersion === null ? saved === null : saved?.version === expectedVersion) ? 1 : 0);
   }
   await tx.colorPlacement.upsert({ where: { colorId_side: { colorId, side } }, create: { colorId, side, ...input }, update: { ...input, version: { increment: 1 } } });
  }, client);
 },
 async getCompositeSpec(styleId: string, designId: string | null, colorId: string, side: Side): Promise<CompositeSpec> {
  return withTransaction(async tx=>(await compose(tx,styleId,designId,colorId,side)).spec,client);
 },
 }; }
export const setBlankPhoto = (ctx: RequestContext, style: string, color: string | null, side: Side, asset: string) => createArtworkService().setBlankPhoto(ctx, style, color, side, asset);
export const savePlacement = (ctx: RequestContext, style: string, design: string, side: Side, color: string | null, values: PlacementValues) => createArtworkService().savePlacement(ctx, style, design, side, color, values);
export const getCompositeSpec = (style: string, design: string | null, color: string, side: Side) => createArtworkService().getCompositeSpec(style, design, color, side);
