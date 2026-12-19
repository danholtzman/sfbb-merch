import { galleryCollection } from "../../../../features/artwork/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) { return galleryCollection(request); }
export function POST(request: Request) { return galleryCollection(request); }
