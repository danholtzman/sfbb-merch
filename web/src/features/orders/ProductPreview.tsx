"use client";
import { useState } from "react";
import type { ColorView, DesignView, StyleView } from "../../domain/types";
import { CompositePreview } from "../artwork/ShirtComposite";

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

/** One artwork on a flat square of the item color, so members can see the design itself. */
export function ArtworkSwatch({ assetId, hex, label }: { assetId: string; hex: string; label: string }) {
 const [failed, setFailed] = useState<string | null>(null);
 return <div className="design-view"><div className="design-fit"><div className="design-swatch" role="img" aria-label={label} style={{ backgroundColor: hex }}>
  {failed === assetId ? <span className="design-swatch-error">Artwork unavailable</span> : <img src={`/api/assets/${assetId}`} alt="" draggable={false} onError={() => setFailed(assetId)} />}
 </div></div></div>;
}

export function ProductPreview({ style, color, design, view, revision }: { style: StyleView; color: ColorView; design: DesignView | null; view: ProductView; revision: number }) {
 const label = viewLabel(style, color, view);
 if (view === "front-design" || view === "back-design") {
  const assetId = view === "front-design" ? design?.frontAssetId : design?.backAssetId;
  if (assetId) return <ArtworkSwatch assetId={assetId} hex={color.hex} label={label} />;
 }
 const side = view === "back" ? "back" : "front";
 return <CompositePreview styleId={style.id} designId={design?.id ?? null} colorId={color.id} side={side} revision={revision} label={label} />;
}

export function ViewToggle({ views, view, onView }: { views: ProductView[]; view: ProductView; onView: (view: ProductView) => void }) {
 return <div className="shirt-view-toggle" role="group" aria-label="Product view">{views.map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => onView(v)}>{VIEW_LABELS[v]}</button>)}</div>;
}
