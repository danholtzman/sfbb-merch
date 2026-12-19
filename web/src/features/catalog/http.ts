import { z } from "zod";
import { requireActor, authorizeMutation } from "../../server/authorization";
import { apiResponse, jsonData, readSmallJson } from "../../server/http";
import { centsSchema, versionSchema } from "../../domain/schemas";
import { createCatalogService } from "./service";
import { colorsSchema, sizesSchema, designInputSchema, styleDetailsSchema, parseCatalog } from "./colors";
export function catalogCollection(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"), { id } = await params;
  const service = createCatalogService();
  if (request.method === "GET") return jsonData(await service.getCatalog(ctx, id));
  await authorizeMutation(request, ctx);
  return jsonData(await service.createStyle(ctx, id, await readSmallJson(request, 32768)));
 });
}
export function catalogMutation(request: Request, params: Promise<{ id: string }>, operation: "details" | "price" | "colors" | "sizes" | "delete") {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx);
  const { id } = await params, raw = await readSmallJson(request, 32768), service = createCatalogService();
  const base = z.strictObject({ expectedVersion: versionSchema });
  if (operation === "details") { const { expectedVersion, ...details } = parseCatalog(base.extend(styleDetailsSchema.shape), raw); return jsonData(await service.updateStyleDetails(ctx, id, expectedVersion, details)); }
  if (operation === "price") { const input = parseCatalog(base.extend({ unitPriceCents: centsSchema }), raw); return jsonData(await service.updateStylePrice(ctx, id, input.expectedVersion, input.unitPriceCents)); }
  if (operation === "sizes") { const input = parseCatalog(base.extend({ sizes: sizesSchema }), raw); return jsonData(await service.saveStyleSizes(ctx, id, input.expectedVersion, input.sizes)); }
  if (operation === "colors") { const input = parseCatalog(base.extend({ colors: colorsSchema }), raw); return jsonData(await service.saveStyleColors(ctx, id, input.expectedVersion, input.colors)); }
  const { expectedVersion } = parseCatalog(base, raw); await service.deleteStyle(ctx, id, expectedVersion); return jsonData({ deletedStyleId: id });
 });
}
/** Adds a design to an item (JSON expectedVersion of the item, name, frontArtworkId, backArtworkId). */
export function designCollection(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params;
  const { expectedVersion, ...design } = parseCatalog(designInputSchema.extend({ expectedVersion: versionSchema }), await readSmallJson(request));
  return jsonData(await createCatalogService().createDesign(ctx, id, expectedVersion, design));
 });
}
/** Changes (PATCH name, frontArtworkId, backArtworkId) or deletes one design, by the design's expectedVersion. */
export function designMutation(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params, raw = await readSmallJson(request), service = createCatalogService();
  if (request.method === "DELETE") { const { expectedVersion } = parseCatalog(z.strictObject({ expectedVersion: versionSchema }), raw); return jsonData(await service.deleteDesign(ctx, id, expectedVersion)); }
  const { expectedVersion, ...design } = parseCatalog(designInputSchema.extend({ expectedVersion: versionSchema }), raw);
  return jsonData(await service.updateDesign(ctx, id, expectedVersion, design));
 });
}
