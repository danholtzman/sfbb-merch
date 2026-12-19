import { galleryItem } from "../../../../../features/artwork/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) { return galleryItem(request, context.params); }
export function DELETE(request: Request, context: { params: Promise<{ id: string }> }) { return galleryItem(request, context.params); }
