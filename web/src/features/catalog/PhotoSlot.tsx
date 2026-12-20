"use client";
/* eslint-disable @next/next/no-img-element -- Product photos are authenticated assets or temporary browser object URLs. */
import { useState } from "react";
import { UploadSpinner } from "../../components/UploadSpinner";
/**
 * One product photo of one color and side. With no photo it is an upload target,
 * marked when the photo is needed before the season can be published.
 * While a photo uploads, and until the new photo has loaded, the slot shows a spinner.
 */
export function PhotoSlot({ colorName, side, url, required, disabled = false, onFile, onRemove }: {
 colorName: string; side: "front" | "back"; url: string | null; required: boolean; disabled?: boolean;
 onFile: (file: File) => Promise<void> | void; onRemove?: () => Promise<void> | void;
}) {
 const [working, setWorking] = useState(false), [error, setError] = useState(""), [loadedUrl, setLoadedUrl] = useState<string | null>(null), [failedUrl, setFailedUrl] = useState<string | null>(null);
 const name = colorName.trim() || "this color", label = side === "front" ? "Front" : "Back";
 const loading = !!url && url !== loadedUrl && url !== failedUrl, busy = working || loading;
 async function take(file: File) { setWorking(true); setError(""); try { await onFile(file); } catch (e) { setError((e as { message?: string })?.message ?? "Upload failed. Please try again."); } finally { setWorking(false); } }
 const input = (text: string) => <input type="file" accept="image/png,image/jpeg" aria-label={`${text} ${name} ${side} photo`} disabled={disabled || busy} onChange={async e => { const field = e.currentTarget, file = field.files?.[0]; if (file) { try { await take(file); } finally { field.value = ""; } } }} />;
 return <div className="photo-slot" aria-busy={busy || undefined}>
  <span className="photo-slot-label">{label}{side === "back" && !required && <span className="optional"> (optional)</span>}</span>
  {url ? <>
   <span className={`photo-frame${busy ? " is-uploading" : ""}`}>
    <img src={url} alt={`${name} ${side} product photo`} onLoad={() => setLoadedUrl(url)} onError={() => setFailedUrl(url)} />
    {busy && <UploadSpinner overlay />}
   </span>
   {working ? <span className="photo-actions upload-progress" role="status"><UploadSpinner />Uploading…</span>
    : <span className="photo-actions"><label className={`text-button link${busy ? " is-disabled" : ""}`}>{input("Replace")}Replace</label>{onRemove && <button type="button" className="text-button muted" disabled={disabled || busy} aria-label={`Remove ${name} ${side} photo`} onClick={() => void onRemove()}>Remove</button>}</span>}
  </> : <label className={`photo-empty${required ? " required" : ""}${working ? " is-uploading" : ""}`}>{input("Upload")}{working ? <><UploadSpinner /><span className="upload-progress" role="status">Uploading…</span></> : <><span aria-hidden="true">+</span>Upload photo<small>{required ? "Needed to publish" : "Optional"}</small></>}</label>}
  {error && <p className="form-error" role="alert">{error}</p>}
 </div>;
}
