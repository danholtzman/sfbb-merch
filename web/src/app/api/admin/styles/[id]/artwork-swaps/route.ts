import { catalogMutation } from "../../../../../../features/catalog/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** PUT { expectedVersion, colorId, swaps: [{ fromArtworkId, toArtworkId }] } replaces one color's artwork swaps. */
export function PUT(request: Request, context: { params: Promise<{ id: string }> }) { return catalogMutation(request, context.params, "swaps"); }
