import { z } from "zod";
import { requireActor, authorizeMutation } from "../../server/authorization";
import { apiResponse, jsonData, readSmallJson } from "../../server/http";
import { centsSchema, idSchema, versionSchema } from "../../domain/schemas";
import { createSeasonDesignService, updateSeasonDesignSchema } from "./season-designs";
import { createCatalogService } from "./service";
import { createGroupService, groupInputSchema } from "./group-service";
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
export function catalogMutation(request: Request, params: Promise<{ id: string }>, operation: "details" | "price" | "colors" | "sizes" | "swaps" | "delete") {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx);
  const { id } = await params, raw = await readSmallJson(request, 32768), service = createCatalogService();
  const base = z.strictObject({ expectedVersion: versionSchema });
  if (operation === "details") { const { expectedVersion, ...details } = parseCatalog(base.extend(styleDetailsSchema.shape), raw); return jsonData(await service.updateStyleDetails(ctx, id, expectedVersion, details)); }
  if (operation === "price") { const input = parseCatalog(base.extend({ unitPriceCents: centsSchema }), raw); return jsonData(await service.updateStylePrice(ctx, id, input.expectedVersion, input.unitPriceCents)); }
  if (operation === "sizes") { const input = parseCatalog(base.extend({ sizes: sizesSchema }), raw); return jsonData(await service.saveStyleSizes(ctx, id, input.expectedVersion, input.sizes)); }
  if (operation === "colors") { const input = parseCatalog(base.extend({ colors: colorsSchema }), raw); return jsonData(await service.saveStyleColors(ctx, id, input.expectedVersion, input.colors)); }
  if (operation === "swaps") { const { expectedVersion, ...swaps } = parseCatalog(base.extend({ colorId: z.unknown(), swaps: z.unknown() }), raw); return jsonData(await service.saveArtworkSwaps(ctx, id, expectedVersion, swaps)); }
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
/** GET a season's designs and which items offer them; POST { artworkIds, offerOnAll } adds designs from gallery artwork. */
export function seasonDesignCollection(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"), { id } = await params, service = createSeasonDesignService();
  if (request.method === "GET") return jsonData(await service.list(ctx, id));
  await authorizeMutation(request, ctx);
  return jsonData(await service.addFromArtwork(ctx, id, await readSmallJson(request, 16384)));
 });
}
/** POST { name, frontArtworkId, backArtworkId, offerOnAll } adds one season design. */
export function newSeasonDesign(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params;
  return jsonData(await createSeasonDesignService().create(ctx, id, await readSmallJson(request)));
 });
}
/** POST { changes: [{ seasonDesignId, styleId, offered }] } turns season designs on or off for items. */
export function seasonDesignOffers(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params;
  const { changes } = parseCatalog(z.strictObject({ changes: z.unknown() }), await readSmallJson(request, 262144));
  return jsonData(await createSeasonDesignService().setOffers(ctx, id, changes));
 });
}
/**
 * PATCH (name, frontArtworkId, backArtworkId, allSeasons) or DELETE one season design, by its
 * expectedVersion. seasonId names the season being viewed, needed for an all-seasons design.
 */
export function seasonDesignMutation(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params, raw = await readSmallJson(request), service = createSeasonDesignService();
  if (request.method === "DELETE") { const { expectedVersion, seasonId } = parseCatalog(z.strictObject({ expectedVersion: versionSchema, seasonId: idSchema.optional() }), raw); return jsonData(await service.remove(ctx, id, expectedVersion, seasonId)); }
  const { expectedVersion, ...design } = parseCatalog(updateSeasonDesignSchema.extend({ expectedVersion: versionSchema }), raw);
  return jsonData(await service.update(ctx, id, expectedVersion, design));
 });
}
/** POST { seasonDesignId, offered } turns one season design on or off for this item. */
export function itemSeasonDesign(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params;
  const input = parseCatalog(z.strictObject({ seasonDesignId: idSchema, offered: z.boolean() }), await readSmallJson(request));
  return jsonData(await createCatalogService().setSeasonDesignOffered(ctx, id, input.seasonDesignId, input.offered));
 });
}
/** POST { side, fromArtworkId, toArtworkId } swaps artwork on every season design that uses it. */
export function seasonDesignArtwork(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params;
  return jsonData(await createSeasonDesignService().replaceArtwork(ctx, id, await readSmallJson(request)));
 });
}
/**
 * PATCH { expectedVersion, seasonId, everySeason } turns "Offer every season" on or off, from the
 * season being viewed; PATCH { expectedVersion, seasonId, offered } offers an every-season item in
 * one season or skips it there.
 */
export function styleSeasons(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params;
  const input = parseCatalog(z.union([z.strictObject({ expectedVersion: versionSchema, seasonId: idSchema, everySeason: z.boolean() }), z.strictObject({ expectedVersion: versionSchema, seasonId: idSchema, offered: z.boolean() })]), await readSmallJson(request));
  const service = createCatalogService();
  return jsonData("everySeason" in input ? await service.setEverySeason(ctx, id, input.expectedVersion, input.everySeason, input.seasonId) : await service.setSeasonOffered(ctx, id, input.expectedVersion, input.seasonId, input.offered));
 });
}
/** POST { name, styleIds, colorIds } groups items of one season into one shop card. */
export function groupCollection(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params;
  return jsonData(await createGroupService().createGroup(ctx, id, await readSmallJson(request, 32768)));
 });
}
/** PATCH { expectedVersion, name, styleIds, colorIds } replaces a group; DELETE { expectedVersion } ungroups its items. */
export function groupMutation(request: Request, params: Promise<{ id: string }>) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx); const { id } = await params, raw = await readSmallJson(request, 32768), service = createGroupService();
  if (request.method === "DELETE") { await service.deleteGroup(ctx, id, parseCatalog(z.strictObject({ expectedVersion: versionSchema }), raw).expectedVersion); return jsonData({ deletedGroupId: id }); }
  const { expectedVersion, ...group } = parseCatalog(groupInputSchema.extend({ expectedVersion: versionSchema }), raw);
  return jsonData(await service.updateGroup(ctx, id, expectedVersion, group));
 });
}
