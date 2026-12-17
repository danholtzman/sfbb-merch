import { merchTypeMutation } from "../../../../../features/merch-types/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) { return merchTypeMutation(request, context.params, "update"); }
export function DELETE(request: Request, context: { params: Promise<{ id: string }> }) { return merchTypeMutation(request, context.params, "delete"); }
