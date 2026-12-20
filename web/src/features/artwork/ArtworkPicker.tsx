"use client";
/* eslint-disable @next/next/no-img-element -- Authenticated gallery thumbnails must be fetched directly with the browser session cookie. */
import { useState } from "react";
import type { ArtworkView } from "../../domain/types";
import { ArtworkChooser } from "./ArtworkChooser";
import { sizedUrl } from "./image-loading";
/**
 * One artwork slot: shows the chosen gallery artwork with Change and Remove.
 * Choosing opens the artwork chooser, which can also upload new artwork.
 */
export function ArtworkPicker({ label, value, assetId, gallery, optional = false, disabled = false, context, seasonId, onChange, onUpload }: {
 label: string; value: string | null; assetId?: string | null; gallery: ArtworkView[] | null; optional?: boolean; disabled?: boolean;
 /** Shown under the chooser's title, such as "Club tee · Main design". */ context?: string; seasonId?: string;
 onChange: (artworkId: string | null) => Promise<void> | void; onUpload: (file: File) => Promise<ArtworkView>;
}) {
 const [open, setOpen] = useState(false);
 const selected = gallery?.find(a => a.id === value);
 const url = selected?.url ?? (assetId ? `/api/assets/${assetId}` : null);
 return <section className="artwork-slot artwork-picker">
  <h4>{label}{optional && <span className="optional"> (optional)</span>}</h4>
  {value && url ? <div className="picked-artwork"><img src={sizedUrl(url, "preview")} alt={`${label}: ${selected?.name ?? "chosen artwork"}`} /><div><strong>{selected?.name ?? "Chosen artwork"}</strong><span className="picker-actions"><button type="button" className="text-button link" disabled={disabled} onClick={() => setOpen(true)} aria-label={`Change ${label.toLowerCase()}`}>Change…</button><button type="button" className="text-button muted" disabled={disabled} onClick={() => void onChange(null)} aria-label={`Remove ${label.toLowerCase()}`}>Remove</button></span></div></div>
   : <button type="button" className="choose-artwork" disabled={disabled} onClick={() => setOpen(true)} aria-label={`Choose ${label.toLowerCase()}`}>Choose artwork…</button>}
  {open && <ArtworkChooser title={`Choose ${label.toLowerCase()}`} subtitle={context} gallery={gallery} value={value} seasonId={seasonId} onUpload={onUpload} onClose={() => setOpen(false)} onChoose={async id => { setOpen(false); await onChange(id); }} />}
 </section>;
}
