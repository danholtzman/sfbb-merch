"use client";
/* eslint-disable @next/next/no-img-element -- Product photos are authenticated assets or temporary browser object URLs. */
import { useState } from "react";
/**
 * One product photo of one color and side. With no photo it is an upload target,
 * marked when the photo is needed before the season can be published.
 */
export function PhotoSlot({ colorName, side, url, required, disabled = false, onFile, onRemove }: {
 colorName: string; side: "front" | "back"; url: string | null; required: boolean; disabled?: boolean;
 onFile: (file: File) => Promise<void> | void; onRemove?: () => Promise<void> | void;
}) {
 const [working, setWorking] = useState(false), [error, setError] = useState("");
 const name = colorName.trim() || "this color", label = side === "front" ? "Front" : "Back";
 async function take(file: File) { setWorking(true); setError(""); try { await onFile(file); } catch (e) { setError((e as { message?: string })?.message ?? "Upload failed. Please try again."); } finally { setWorking(false); } }
 const input = (text: string) => <input type="file" accept="image/png,image/jpeg" aria-label={`${text} ${name} ${side} photo`} disabled={disabled || working} onChange={async e => { const field = e.currentTarget, file = field.files?.[0]; if (file) { try { await take(file); } finally { field.value = ""; } } }} />;
 return <div className="photo-slot">
  <span className="photo-slot-label">{label}{side === "back" && !required && <span className="optional"> (optional)</span>}</span>
  {url ? <>
   <img src={url} alt={`${name} ${side} product photo`} />
   <span className="photo-actions"><label className="text-button link">{input("Replace")}Replace</label>{onRemove && <button type="button" className="text-button muted" disabled={disabled || working} aria-label={`Remove ${name} ${side} photo`} onClick={() => void onRemove()}>Remove</button>}</span>
  </> : <label className={`photo-empty${required ? " required" : ""}`}>{input("Upload")}<span aria-hidden="true">+</span>{working ? "Uploading…" : "Upload photo"}<small>{required ? "Needed to publish" : "Optional"}</small></label>}
  {error && <p className="form-error" role="alert">{error}</p>}
 </div>;
}
