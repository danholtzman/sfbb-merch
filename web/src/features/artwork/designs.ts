import type { DesignView } from "../../domain/types";
/** Prisma include for an item's designs with their gallery artwork, in display order. */
export const designInclude = { orderBy: { position: "asc" }, include: { frontArtwork: true, backArtwork: true } } as const;
type LoadedDesign = { id: string; styleId: string; seasonDesignId: string | null; name: string; frontArtworkId: string | null; backArtworkId: string | null; position: number; version: number; frontArtwork: { assetId: string } | null; backArtwork: { assetId: string } | null };
export function designView(design: LoadedDesign): DesignView {
 return { id: design.id, styleId: design.styleId, seasonDesignId: design.seasonDesignId, name: design.name, frontArtworkId: design.frontArtworkId, backArtworkId: design.backArtworkId, frontAssetId: design.frontArtwork?.assetId ?? null, backAssetId: design.backArtwork?.assetId ?? null, position: design.position, version: design.version };
}
/** The name a new item's first design gets. Members only see design names when an item has more than one. */
export const DEFAULT_DESIGN_NAME = "Main design";
