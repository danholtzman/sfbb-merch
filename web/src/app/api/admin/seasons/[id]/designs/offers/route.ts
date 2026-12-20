import { seasonDesignOffers } from "../../../../../../../features/catalog/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function POST(request: Request, context: { params: Promise<{ id: string }> }) { return seasonDesignOffers(request, context.params); }
