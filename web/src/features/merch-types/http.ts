import { z } from "zod";
import { requireActor, authorizeMutation } from "../../server/authorization";
import { apiResponse, jsonData, readSmallJson } from "../../server/http";
import { versionSchema } from "../../domain/schemas";
import { createMerchTypeService, merchTypeSchema, parseMerchType } from "./service";
const versioned = z.strictObject({ expectedVersion: versionSchema });
export function merchTypeCollection(request: Request) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"), service = createMerchTypeService();
  if (request.method === "GET") return jsonData(await service.listTypes(ctx));
  await authorizeMutation(request, ctx);
  return jsonData(await service.createType(ctx, await readSmallJson(request, 4096)));
 });
}
export function merchTypeMutation(request: Request, params: Promise<{ id: string }>, operation: "update" | "delete") {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx);
  const { id } = await params, raw = await readSmallJson(request, 4096), service = createMerchTypeService();
  if (operation === "update") { const { expectedVersion, ...input } = parseMerchType(versioned.extend(merchTypeSchema.shape), raw); return jsonData(await service.updateType(ctx, id, expectedVersion, input)); }
  const { expectedVersion } = parseMerchType(versioned, raw); await service.deleteType(ctx, id, expectedVersion); return jsonData({ deletedTypeId: id });
 });
}
export function merchTypeOrder(request: Request) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"); await authorizeMutation(request, ctx);
  return jsonData(await createMerchTypeService().reorderTypes(ctx, await readSmallJson(request, 16384)));
 });
}
