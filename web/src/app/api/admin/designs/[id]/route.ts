import { designMutation } from "../../../../../features/catalog/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) { return designMutation(request, context.params); }
export function DELETE(request: Request, context: { params: Promise<{ id: string }> }) { return designMutation(request, context.params); }
