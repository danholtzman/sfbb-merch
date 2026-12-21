"use client";
/* eslint-disable @next/next/no-img-element -- Authenticated gallery thumbnails must be fetched directly with the browser session cookie. */
import { useState } from "react";
import type { ArtworkSwapView, ArtworkView } from "../../domain/types";
import { ArtworkChooser } from "../artwork/ArtworkChooser";
import { sizedUrl } from "../artwork/image-loading";
import type { CatalogStyle } from "./service";
export type SwapInput = { fromArtworkId: string; toArtworkId: string };
type Color = { id: string; name: string; hex: string };
/** The artwork an item's designs use, front then back, each once. */
export function designArtworkIds(style: CatalogStyle) {
 return [...new Set(style.designs.flatMap(d => [d.frontArtworkId, d.backArtworkId]).filter((id): id is string => !!id))];
}
function Thumb({ assetId, background, label }: { assetId: string | null | undefined; background: string; label: string }) {
 return <span className="swap-thumb" style={{ background }}>{assetId ? <img src={sizedUrl(`/api/assets/${assetId}`, "preview")} alt={label} /> : null}</span>;
}
/**
 * One color's artwork swaps: on this color, every design on the item shows other artwork
 * wherever it would show the chosen artwork, such as a dark logo on white. Each change saves at once.
 */
export function ArtworkSwaps({ style, color, gallery, disabled = false, onSave, onPlace, onPlaceColor, onUpload }: {
 style: CatalogStyle; color: Color; gallery: ArtworkView[] | null; disabled?: boolean;
 onSave: (colorId: string, swaps: SwapInput[]) => Promise<void>; onPlace?: (swap: ArtworkSwapView) => void; onPlaceColor?: (colorId: string) => void; onUpload: (file: File) => Promise<ArtworkView>;
}) {
 const swaps = (style.artworkSwaps ?? []).filter(s => s.colorId === color.id);
 const [picking, setPicking] = useState(false), [choosing, setChoosing] = useState<{ fromArtworkId: string; swap?: ArtworkSwapView } | null>(null);
 const used = designArtworkIds(style), candidates = used.filter(id => !swaps.some(s => s.fromArtworkId === id));
 // The color's placement for every design, beside its swaps.
 const ownPlacement = style.colorPlacements.some(p => p.colorId === color.id);
 const placementText = `Placement on ${color.name}: ${ownPlacement ? "its own" : "same as other colors"}`;
 const placementButton = onPlaceColor && <button type="button" className="text-button link" disabled={disabled || !used.length} title={used.length ? undefined : "Choose design artwork first"} onClick={() => onPlaceColor(color.id)} aria-label={`Placement on ${color.name}`}>Placement…</button>;
 const artwork = (id: string) => gallery?.find(a => a.id === id);
 const name = (id: string) => artwork(id)?.name ?? "Artwork";
 const asList = (list: Array<{ fromArtworkId: string; toArtworkId: string }>) => list.map(({ fromArtworkId, toArtworkId }) => ({ fromArtworkId, toArtworkId }));
 async function choose(fromArtworkId: string, toArtworkId: string) {
  setChoosing(null); setPicking(false);
  if (toArtworkId === fromArtworkId) return;
  const others = swaps.filter(s => s.fromArtworkId !== fromArtworkId);
  await onSave(color.id, [...asList(others), { fromArtworkId, toArtworkId }]);
 }
 const remove = (swap: ArtworkSwapView) => onSave(color.id, asList(swaps.filter(s => s.id !== swap.id)));
 const chooser = choosing && <ArtworkChooser title={`Artwork to use on ${color.name}`} subtitle={`Instead of ${name(choosing.fromArtworkId)}, on every ${style.name} design`} gallery={gallery?.filter(a => a.id !== choosing.fromArtworkId) ?? null} value={choosing.swap?.toArtworkId ?? null} seasonId={style.seasonId ?? undefined} onUpload={onUpload} onClose={() => setChoosing(null)} onChoose={id => choose(choosing.fromArtworkId, id)} />;

 if (picking) return <div className="artwork-swaps" role="group" aria-label={`Swap artwork on ${color.name}`}>
  <h4>Swap artwork on {color.name}</h4>
  <p className="field-help">Pick the artwork to replace. Next, choose what {style.name} shows on {color.name} instead.</p>
  <div className="swap-sources">{candidates.map(id => <button type="button" key={id} className="swap-source" disabled={disabled} onClick={() => setChoosing({ fromArtworkId: id })}>
   <Thumb assetId={artwork(id)?.assetId} background="var(--art-bg)" label="" /><strong>{name(id)}</strong></button>)}</div>
  <button type="button" className="text-button muted" onClick={() => setPicking(false)}>Cancel</button>
  {chooser}
 </div>;

 // One compact line: what the color shows and where, with both actions on the right.
 if (!swaps.length) return <div className="artwork-swaps none">
  <span className="swap-summary"><span>Artwork on {color.name}: same as the designs</span>{onPlaceColor && <span>{placementText}</span>}</span>
  <span className="swap-actions">
   <button type="button" className="text-button link" disabled={disabled || !candidates.length} title={candidates.length ? undefined : "Choose design artwork first"} onClick={() => setPicking(true)} aria-label={`Swap artwork on ${color.name}`}>Swap artwork…</button>
   {placementButton}
  </span>
 </div>;

 return <div className="artwork-swaps" role="group" aria-label={`Artwork on ${color.name}`}>
  <h4>Artwork on {color.name} <span className="swap-count">{swaps.length} swap{swaps.length === 1 ? "" : "s"}</span></h4>
  <p className="field-help">Every design on {style.name} uses these instead when a member picks {color.name}. Use Placement… to move a swapped artwork on {color.name} alone.</p>
  <ul className="swap-list">{swaps.map(swap => <li key={swap.id} className="swap-row">
   <Thumb assetId={artwork(swap.fromArtworkId)?.assetId} background="var(--art-bg)" label="" /><strong>{name(swap.fromArtworkId)}</strong>
   <span className="swap-arrow" aria-label="shows as">→</span>
   <Thumb assetId={swap.toAssetId} background={color.hex} label="" /><strong>{name(swap.toArtworkId)}</strong>
   <span className="swap-placement">{swap.placedSides?.length ? "Own placement" : "Same placement as other colors"}</span>
   <span className="swap-actions">
    {onPlace && <button type="button" className="text-button link" disabled={disabled} onClick={() => onPlace(swap)} aria-label={`Place ${name(swap.toArtworkId)} on ${color.name}`}>Placement…</button>}
    <button type="button" className="text-button link" disabled={disabled} onClick={() => setChoosing({ fromArtworkId: swap.fromArtworkId, swap })} aria-label={`Change what ${name(swap.fromArtworkId)} shows as on ${color.name}`}>Change…</button>
    <button type="button" className="text-button muted" disabled={disabled} onClick={() => void remove(swap)} aria-label={`Remove swap for ${name(swap.fromArtworkId)} on ${color.name}`}>Remove</button>
   </span>
  </li>)}</ul>
  <div className="swap-footer">
   {!!candidates.length ? <button type="button" className="text-button link add-swap" disabled={disabled} onClick={() => setPicking(true)}>+ Swap another artwork</button> : <span />}
   {onPlaceColor && <span className="swap-actions"><span className="swap-placement">{placementText}</span>{placementButton}</span>}
  </div>
  {chooser}
 </div>;
}
