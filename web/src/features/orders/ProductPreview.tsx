"use client";
import { useEffect, useState } from "react";
import type { ColorView, DesignView, StyleView } from "../../domain/types";
import { CompositePreview, PreviewSpinner, useSharpest } from "../artwork/ShirtComposite";
import { isLoaded, loadImage, sizedUrl, type ImageSize } from "../artwork/image-loading";
import { designOnColor } from "../artwork/swaps";

/** The views a shop card can show: the item photo from each side, and each side's artwork alone on the chosen color. */
export type ProductView = "front" | "back" | "front-design" | "back-design";
export const VIEW_LABELS: Record<ProductView, string> = { front: "Front", back: "Back", "front-design": "Front design", "back-design": "Back design" };

export function availableViews(style: StyleView, color: ColorView | undefined, design: DesignView | null | undefined): ProductView[] {
 const views: ProductView[] = ["front"];
 if (color && style.backPhotoColorIds?.includes(color.id)) views.push("back");
 if (style.supportsArtwork && design?.frontAssetId) views.push("front-design");
 if (style.supportsArtwork && design?.backAssetId) views.push("back-design");
 return views;
}

export function viewLabel(style: StyleView, color: ColorView, view: ProductView) {
 return view === "front" || view === "back" ? `${style.name} ${view} in ${color.name}` : `${style.name} ${view === "front-design" ? "front" : "back"} design on ${color.name}`;
}

/**
 * One artwork on a flat square of the item color, so members can see the design itself. A newly
 * picked artwork keeps the previous one in view, with a spinner, until it has loaded.
 */
export function ArtworkSwatch({ assetId, hex, label, size = "preview" }: { assetId: string; hex: string; label: string; size?: ImageSize }) {
 const url = `/api/assets/${assetId}`;
 const [failed, setFailed] = useState<string | null>(null), [shown, setShown] = useState<string | null>(() => isLoaded(sizedUrl(url, "preview")) ? url : null);
 useEffect(() => { let active = true; void loadImage(sizedUrl(url, "preview")).then(() => { if (active) setShown(url); }); return () => { active = false; }; }, [url]);
 const drawn = useSharpest(shown, size), loading = shown !== url, sharpening = !!drawn && drawn !== (shown && sizedUrl(shown, size));
 return <div className="design-view"><div className="design-fit"><div className={`design-swatch${loading && shown ? " is-updating" : ""}`} role="img" aria-label={label} aria-busy={loading || undefined} style={{ backgroundColor: hex }}>
  {failed === assetId ? <span className="design-swatch-error">Artwork unavailable</span> : drawn && <img src={drawn} alt="" draggable={false} onError={() => setFailed(shown === url ? assetId : null)} />}
  {failed !== assetId && (loading ? <PreviewSpinner /> : sharpening && <PreviewSpinner corner />)}
 </div></div></div>;
}

export function ProductPreview({ style, color, design, view, revision, size = "preview" }: { style: StyleView; color: ColorView; design: DesignView | null; view: ProductView; revision: number; size?: ImageSize }) {
 const label = viewLabel(style, color, view);
 if (view === "front-design" || view === "back-design") {
  // The item may show other artwork on this color, such as a dark logo on white.
  const shown = designOnColor(style.artworkSwaps, design, color.id), assetId = view === "front-design" ? shown?.frontAssetId : shown?.backAssetId;
  if (assetId) return <ArtworkSwatch assetId={assetId} hex={color.hex} label={label} size={size} />;
 }
 const side = view === "back" ? "back" : "front";
 return <CompositePreview styleId={style.id} designId={design?.id ?? null} colorId={color.id} side={side} revision={revision} label={label} size={size} />;
}

export function ViewToggle({ views, view, onView }: { views: ProductView[]; view: ProductView; onView: (view: ProductView) => void }) {
 return <div className="shirt-view-toggle" role="group" aria-label="Product view">{views.map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => onView(v)}>{VIEW_LABELS[v]}</button>)}</div>;
}
