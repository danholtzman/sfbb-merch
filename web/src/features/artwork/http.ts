import { z } from "zod";
import { AppError } from "../../domain/errors";
import { requireActor, authorizeMutation } from "../../server/authorization";
import { apiResponse, jsonData, readSmallJson } from "../../server/http";
import { db } from "../../server/db";
import { idSchema, sideSchema, versionSchema, placementSchema } from "../../domain/schemas";
import { parseCatalog } from "../catalog/colors";
import { createCatalogService } from "../catalog/service";
import { createArtworkService, artworkName } from "./service";
import { MAX_IMAGE_BYTES, runtimeAssets } from "./assets";
async function uploadForm(request: Request): Promise<FormData> {
 if (!request.headers.get("Content-Type")?.startsWith("multipart/form-data;")) throw new Error("Expected multipart upload");
 const reader = request.body?.getReader(); if (!reader) return new FormData();
 const chunks: Uint8Array[] = []; let bytes = 0;
 try { while (true) { const next = await reader.read(); if (next.done) break; bytes += next.value.length; if (bytes > MAX_IMAGE_BYTES + 65536) { await reader.cancel(); throw new Error("Too large"); } chunks.push(next.value); } }
 finally { reader.releaseLock(); }
 return new Request(request.url, { method: "POST", headers: { "Content-Type": request.headers.get("Content-Type")! }, body: new Uint8Array(Buffer.concat(chunks)) }).formData();
}
/** Lists the artwork gallery, or uploads one PNG into it (multipart file, optional name). */
export function galleryCollection(request: Request) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"), service = createArtworkService();
  if (request.method === "GET") return jsonData(await service.listArtwork(ctx));
  await authorizeMutation(request, ctx);
  let form: FormData; try { form = await uploadForm(request); } catch { throw new AppError("INVALID_IMAGE", 422, "Choose one PNG of at most 8 MB."); }
  for (const key of form.keys()) if (!["file", "name"].includes(key) || form.getAll(key).length !== 1) throw new AppError("INVALID_INPUT", 422, "Invalid upload fields.");
  const file = form.get("file"), rawName = form.get("name");
  if (!(file instanceof File)) throw new AppError("INVALID_IMAGE", 422, "Choose a PNG.");
  if (rawName !== null && typeof rawName !== "string") throw new AppError("INVALID_INPUT", 422, "Invalid artwork name.");
  // The original file name is only a display label; storage keys never use it.
  const name = rawName?.trim() ? parseCatalog(z.string().trim().min(1).max(60), rawName) : artworkName(file.name);
  const asset = await runtimeAssets().storeImage(ctx, file, "artwork");
  return jsonData(await service.addArtwork(ctx, asset.id, name));
 });
}
/** Renames (PATCH name) or deletes one gallery artwork. */
export function galleryItem(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params, service = createArtworkService();
  if (request.method === "DELETE") return jsonData(await service.deleteArtwork(ctx, id));
  const { name } = parseCatalog(z.strictObject({ name: z.string().trim().min(1).max(60) }), await readSmallJson(request));
  return jsonData(await service.renameArtwork(ctx, id, name));
 });
}
/** Uploads a blank product photo for one merchandise color and side. */
export function imageUpload(request: Request, params: Promise<{ id: string; side: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx);
  const { id, side: rawSide } = await params; parseCatalog(idSchema, id); const side = parseCatalog(sideSchema, rawSide);
  let form: FormData; try { form = await uploadForm(request); } catch { return Response.json({ error: { code: "INVALID_IMAGE", message: "Choose one image of at most 8 MB." } }, { status: 422, headers: { "Cache-Control": "no-store" } }); }
  for (const key of form.keys()) if (!["file", "expectedVersion", "colorId"].includes(key) || form.getAll(key).length !== 1) return Response.json({ error: { code: "INVALID_INPUT", message: "Invalid upload fields." } }, { status: 422, headers: { "Cache-Control": "no-store" } });
  const file = form.get("file"), version = parseCatalog(z.string().regex(/^\d+$/).transform(Number).pipe(versionSchema), form.get("expectedVersion"));
  const colorId = parseCatalog(idSchema.nullable(), form.get("colorId") || null);
  if (!(file instanceof File)) return Response.json({ error: { code: "INVALID_IMAGE", message: "Choose an image." } }, { status: 422, headers: { "Cache-Control": "no-store" } });
  const style = await db.merchandiseStyle.findUnique({ where: { id } });
  if (!style) throw new AppError("NOT_FOUND", 404, "Merchandise not found.");
  if (style.version !== version) throw new AppError("STALE_VERSION", 409, "This record changed. Reload before uploading.");
  if (colorId && !await db.styleColor.findFirst({ where: { id: colorId, styleId: id } })) throw new AppError("INVALID_COLOR", 422, "The color does not belong to this merchandise.");
  const asset = await runtimeAssets().storeImage(ctx, file, "blank");
  await createArtworkService().setBlankPhoto(ctx, id, colorId, side, asset.id, version);
  return jsonData(await createCatalogService().getStyle(ctx, id));
 });
}
/** Removes a product photo (JSON expectedVersion, colorId). */
export function blankPhotoRemoval(request: Request, params: Promise<{ id: string; side: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx);
  const { id, side: rawSide } = await params; parseCatalog(idSchema, id); const side = parseCatalog(sideSchema, rawSide);
  const input = parseCatalog(z.strictObject({ expectedVersion: versionSchema, colorId: idSchema.nullable() }), await readSmallJson(request));
  return jsonData(await createCatalogService().removeBlankPhoto(ctx, id, input.expectedVersion, input.colorId, side));
 });
}
export function draftBlankUpload(request: Request) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx);
  let form: FormData; try { form = await uploadForm(request); } catch { throw new AppError("INVALID_IMAGE", 422, "Choose one image of at most 8 MB."); }
  if ([...form.keys()].some(key => key !== "file") || form.getAll("file").length !== 1 || !(form.get("file") instanceof File)) throw new AppError("INVALID_IMAGE", 422, "Choose one image.");
  return jsonData(await runtimeAssets().storeImage(ctx, form.get("file") as File, "blank"));
 });
}
/** Serves an image. `?size=preview` gives the smaller copy for cards; without it, the original at full resolution. */
export function assetRead(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  await requireActor(request); const { id } = await params, size = new URL(request.url).searchParams.get("size");
  if (size !== null && size !== "preview") throw new AppError("INVALID_INPUT", 422, "Unknown image size.");
  const store = runtimeAssets(), { bytes, mime } = size === "preview" ? await store.readPreview(id) : await store.readAsset(id);
  // An asset id always names the same bytes (a new upload gets a new id), so the browser may keep it.
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": mime, "Content-Length": String(bytes.length), "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
 });
}
export function compositeRead(request: Request) {
 return apiResponse(async () => { const ctx = await requireActor(request), query = new URL(request.url).searchParams;
 const styleId = parseCatalog(idSchema, query.get("styleId")), designId = query.get("designId") === null ? null : parseCatalog(idSchema, query.get("designId")), colorId = parseCatalog(idSchema, query.get("colorId")), side = parseCatalog(sideSchema, query.get("side"));
 const style = await db.merchandiseStyle.findUnique({ where: { id: styleId }, include: { season: true, offeredSeasons: { include: { season: true } } } });
 // Members see an item once a season that offers it is no longer a draft.
 const seasons = style ? (style.season ? [style.season] : style.offeredSeasons.map(o => o.season)) : [];
 if (!style || (ctx.actor.role !== "admin" && !seasons.some(s => s.lifecycle !== "DRAFT"))) { throw new AppError("NOT_FOUND", 404, "Preview not found."); }
 return jsonData(await createArtworkService().getCompositeSpec(styleId, designId, colorId, side)); });
}
export function placementSave(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => { const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params;
 const input = parseCatalog(z.strictObject({ designId: idSchema, colorId: idSchema.nullable(), side: sideSchema, values: placementSchema, expectedVersion: versionSchema.nullable().optional(), allDesigns: z.boolean().optional(), swapId: idSchema.optional(), colorWide: z.boolean().optional() }), await readSmallJson(request));
 // With swapId, the placement belongs to the color's artwork swap and applies to every design showing it.
 if (input.swapId) await createArtworkService().saveSwapPlacement(ctx, id, input.swapId, input.side, input.values, input.expectedVersion);
 // With colorWide, the placement belongs to the color and applies to every design on it.
 else if (input.colorWide) { if (!input.colorId) throw new AppError("INVALID_INPUT", 422, "Choose a color."); await createArtworkService().saveColorPlacement(ctx, id, input.colorId, input.side, input.values, input.expectedVersion); }
 else await createArtworkService().savePlacement(ctx, id, input.designId, input.side, input.colorId, input.values, input.expectedVersion, input.allDesigns ?? false);
 return jsonData({ saved: true }); });
}

export function placementRead(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async()=>{const ctx=await requireActor(request,"admin"), {id}=await params, query=new URL(request.url).searchParams;
 const designId=parseCatalog(idSchema,query.get("designId")),colorId=parseCatalog(idSchema,query.get("colorId")),side=parseCatalog(sideSchema,query.get("side"));
 return jsonData(await createArtworkService().getPlacementEditor(ctx,id,designId,colorId,side));});
}
