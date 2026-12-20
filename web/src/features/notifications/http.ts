import { requireActor, authorizeMutation } from "../../server/authorization";
import { apiResponse, jsonData, readSmallJson } from "../../server/http";
import { createNotificationService } from "./service";
export function notificationSettings(request: Request) {
 return apiResponse(async () => {
  const ctx = await requireActor(request, "admin"), service = createNotificationService();
  if (request.method === "GET") return jsonData(await service.getSettings(ctx));
  await authorizeMutation(request, ctx);
  return jsonData(await service.saveSettings(ctx, await readSmallJson(request, 16384)));
 });
}
