import type { ArtworkSwapView, DesignView } from "../../domain/types";
type SwapLike = { colorId: string; fromArtworkId: string; toArtworkId: string };
/** The artwork shown on a color: its swap when the item has one for that color, otherwise the artwork itself. */
export function swappedArtwork<T extends SwapLike>(swaps: readonly T[] | undefined, colorId: string, artworkId: string | null): T | null {
 if (!artworkId || !swaps) return null;
 return swaps.find(s => s.colorId === colorId && s.fromArtworkId === artworkId) ?? null;
}
/** A design as members see it on one color, with each side's artwork swapped where the item says so. */
export function designOnColor<D extends DesignView | null | undefined>(swaps: readonly ArtworkSwapView[] | undefined, design: D, colorId: string | undefined): D {
 if (!design || !colorId || !swaps?.length) return design;
 const front = swappedArtwork(swaps, colorId, design.frontArtworkId), back = swappedArtwork(swaps, colorId, design.backArtworkId);
 if (!front && !back) return design;
 return { ...design, ...(front ? { frontArtworkId: front.toArtworkId, frontAssetId: front.toAssetId } : {}), ...(back ? { backArtworkId: back.toArtworkId, backAssetId: back.toAssetId } : {}) };
}
/** Prisma include for an item's swaps with the asset each one shows. */
export const swapInclude = { orderBy: { createdAt: "asc" }, include: { toArtwork: { select: { assetId: true } }, placements: { select: { side: true } } } } as const;
export function swapView(swap: { id: string; colorId: string; fromArtworkId: string; toArtworkId: string; toArtwork: { assetId: string }; placements?: Array<{ side: "front" | "back" }> }): ArtworkSwapView {
 return { id: swap.id, colorId: swap.colorId, fromArtworkId: swap.fromArtworkId, toArtworkId: swap.toArtworkId, toAssetId: swap.toArtwork.assetId, placedSides: (swap.placements ?? []).map(p => p.side).sort() };
}
