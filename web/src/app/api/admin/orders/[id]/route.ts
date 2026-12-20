import { adminOrderMutation } from "../../../../../features/orders/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) { return adminOrderMutation(request, context.params, "edit"); }
export function DELETE(request: Request, context: { params: Promise<{ id: string }> }) { return adminOrderMutation(request, context.params, "delete"); }
