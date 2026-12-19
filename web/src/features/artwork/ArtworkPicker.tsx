"use client";
/* eslint-disable @next/next/no-img-element -- Authenticated gallery thumbnails must be fetched directly with the browser session cookie. */
import { useState } from "react";
import type { ArtworkView } from "../../domain/types";
import { UploadField } from "./UploadField";
/**
 * One artwork slot: shows the chosen gallery artwork and lets the admin pick
 * another from the gallery or upload a new PNG, which joins the gallery.
 */
export function ArtworkPicker({ label, value, assetId, gallery, optional = false, disabled = false, onChange, onUpload }: {
 label: string; value: string | null; assetId?: string | null; gallery: ArtworkView[] | null; optional?: boolean; disabled?: boolean;
 onChange: (artworkId: string | null) => Promise<void> | void; onUpload: (file: File) => Promise<ArtworkView>;
}) {
 const [open, setOpen] = useState(false), [uploading, setUploading] = useState(false), [error, setError] = useState("");
 const selected = gallery?.find(a => a.id === value);
 const url = selected?.url ?? (assetId ? `/api/assets/${assetId}` : null);
 return <section className="artwork-slot artwork-picker">
  <h4>{label}{optional && <span className="optional"> (optional)</span>}</h4>
  {value && url ? <img src={url} alt={`${label}: ${selected?.name ?? "chosen artwork"}`} /> : <div className="empty-upload">No artwork chosen</div>}
  {selected && <p className="artwork-name">{selected.name}</p>}
  <div className="picker-actions">
   <button type="button" className="secondary" disabled={disabled} aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? "Close gallery" : "Choose from gallery"}</button>
   {value && <button type="button" className="text-button" disabled={disabled} onClick={() => void onChange(null)}>Remove</button>}
  </div>
  <UploadField label="Or upload new artwork (PNG)" accept="image/png" disabled={disabled || uploading} onFile={async file => {
   setUploading(true); setError("");
   try { const artwork = await onUpload(file); setOpen(false); await onChange(artwork.id); }
   catch (e) { setError((e as { message?: string })?.message ?? "Upload failed. Please try again."); }
   finally { setUploading(false); }
  }} />
  {uploading && <p className="field-help" role="status">Uploading…</p>}
  {error && <p className="form-error" role="alert">{error}</p>}
  {open && <div className="gallery-choices" role="group" aria-label={`Gallery for ${label.toLowerCase()}`}>
   {gallery === null ? <p className="field-help">Loading gallery…</p> : !gallery.length ? <p className="field-help">The gallery is empty. Upload artwork above or on the Artwork tab.</p> :
    gallery.map(a => <button type="button" key={a.id} className="gallery-choice" aria-pressed={a.id === value} disabled={disabled} onClick={() => { void onChange(a.id); setOpen(false); }}><img src={a.url} alt="" /><span>{a.name}</span></button>)}
  </div>}
 </section>;
}
