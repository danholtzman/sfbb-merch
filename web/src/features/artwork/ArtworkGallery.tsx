"use client";
/* eslint-disable @next/next/no-img-element -- Authenticated gallery thumbnails must be fetched directly with the browser session cookie. */
import { useState } from "react";
import type { ArtworkView } from "../../domain/types";
import { Modal } from "../../components/Modal";
import { ErrorMessage, type SeasonError } from "../seasons/SeasonDialog";
import { catalogRequest } from "../catalog/api";
import { notifyPreviewChange } from "./preview-events";
import { useGallery } from "./gallery-client";
import { sizedUrl } from "./image-loading";
import { UploadSpinner } from "../../components/UploadSpinner";
import { seasonStatusClass } from "../seasons/clock";
import { groupGallery, startsCollapsed, UNUSED_GROUP, type GalleryCard, type GalleryGroup, type GallerySeason } from "./gallery-groups";
const usageLabel = (count: number) => count ? `Used on ${count} item${count === 1 ? "" : "s"}` : "Not used yet";
const countLabel = (count: number) => `${count} artwork${count === 1 ? "" : "s"}`;
/** The admin Artwork tab: every uploaded artwork, shared by all seasons, grouped by the seasons that use it. */
export function ArtworkGallery({ csrfToken, seasons }: { csrfToken: string; seasons: GallerySeason[] }) {
 const gallery = useGallery(csrfToken);
 const [busy, setBusy] = useState(false), [error, setError] = useState<SeasonError | null>(null), [message, setMessage] = useState("");
 const [deleting, setDeleting] = useState<ArtworkView | null>(null), [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
 const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
 const [filter, setFilter] = useState<string | null>(null), [toggled, setToggled] = useState<Record<string, boolean>>({});
 async function run(work: () => Promise<void>) { setBusy(true); setError(null); setMessage(""); try { await work(); } catch (e) { setError(e as SeasonError); } finally { setBusy(false); } }
 async function upload(files: File[]) {
  setUploading({ done: 0, total: files.length });
  try { await run(async () => { for (const [i, file] of files.entries()) { await gallery.upload(file); setUploading({ done: i + 1, total: files.length }); } setMessage(`${files.length} artwork image${files.length === 1 ? "" : "s"} added`); }); }
  finally { setUploading(null); }
 }
 async function rename() {
  const target = renaming; if (!target) return;
  await run(async () => { const next = await catalogRequest<ArtworkView>(csrfToken, `/api/admin/artwork/${target.id}`, "PATCH", { name: target.name }); gallery.setItems(items => items?.map(a => a.id === next.id ? next : a) ?? null); setRenaming(null); setMessage("Name saved"); });
 }
 async function remove(artwork: ArtworkView) {
  await run(async () => { await catalogRequest(csrfToken, `/api/admin/artwork/${artwork.id}`, "DELETE", {}); gallery.setItems(items => items?.filter(a => a.id !== artwork.id) ?? null); setDeleting(null); notifyPreviewChange({}); setMessage(`Deleted “${artwork.name}”`); });
 }
 const items = gallery.items;
 const groups = items ? groupGallery(items, seasons) : [];
 if (uploading && !groups.some(g => g.key === UNUSED_GROUP)) groups.unshift({ key: UNUSED_GROUP, title: "Not used yet", status: null, cards: [] });
 const shown = filter && groups.some(g => g.key === filter) ? groups.filter(g => g.key === filter) : groups;
 const isOpen = (g: GalleryGroup) => filter === g.key || (toggled[g.key] ?? !startsCollapsed(g));
 const card = ({ artwork: a, itemCount, otherSeasons }: GalleryCard) => <li key={a.id} className="gallery-card">
  <img src={sizedUrl(a.url, "preview")} alt={a.name} loading="lazy" decoding="async" />
  {renaming?.id === a.id ? <form className="gallery-rename" onSubmit={e => { e.preventDefault(); void rename(); }}><label>Artwork name<input autoFocus required maxLength={60} value={renaming.name} onChange={e => setRenaming({ id: a.id, name: e.target.value })} /></label><div className="gallery-card-actions"><button className="secondary" type="submit" disabled={busy}>Save</button><button className="text-button" type="button" onClick={() => setRenaming(null)}>Cancel</button></div></form> : <>
   <h3>{a.name}</h3><p className="field-help" title={a.usage.map(u => `${u.seasonName} · ${u.styleName} · ${u.designName} (${u.side})`).join("\n")}>{usageLabel(itemCount)}</p>
   {otherSeasons.length > 0 && <p className="gallery-also">Also in {otherSeasons.join(", ")}</p>}
   <div className="gallery-card-actions"><button className="text-button" type="button" disabled={busy} onClick={() => setRenaming({ id: a.id, name: a.name })}>Rename</button><button className="text-button danger-text" type="button" disabled={busy} onClick={() => { setDeleting(a); setError(null); }}>Delete</button></div>
  </>}
 </li>;
 const placeholders = uploading ? Array.from({ length: uploading.total - uploading.done }, (_, i) => <li key={`uploading-${i}`} className="gallery-card is-placeholder" aria-hidden="true"><span className="gallery-placeholder-image"><UploadSpinner overlay /></span><h3>Uploading…</h3><p className="field-help">{i === 0 ? "Adding to the gallery" : "Waiting"}</p></li>) : [];
 return <section className="artwork-gallery-panel">
  <div className="gallery-toolbar"><div><h2>Artwork gallery</h2><p className="field-help">Artwork uploaded here, or while editing merchandise, can be reused for any design in any season. Transparent PNGs, up to 8 MB each.</p></div>
   <label className={`primary gallery-upload${uploading ? " is-uploading" : ""}`} aria-busy={!!uploading || undefined}>{uploading ? <><UploadSpinner />{uploading.total > 1 ? `Uploading ${Math.min(uploading.done + 1, uploading.total)} of ${uploading.total}…` : "Uploading…"}</> : "Upload artwork"}<input type="file" accept="image/png" aria-label="Upload artwork" multiple disabled={busy} onChange={async event => { const input = event.currentTarget, files = [...(input.files ?? [])]; if (files.length) { try { await upload(files); } finally { input.value = ""; } } }} /></label>
  </div>
  <ErrorMessage error={error ?? gallery.error} />{message && <p role="status" className="saved-message">{message}</p>}
  {uploading && <p role="status" className="visually-hidden">Uploading {uploading.total} artwork image{uploading.total === 1 ? "" : "s"}</p>}
  {items === null ? <p>Loading artwork…</p> : !items.length && !uploading ? <p>No artwork yet. Upload a PNG to start the gallery.</p> : <>
   {groups.length > 1 && <div className="gallery-filter" role="group" aria-label="Show artwork from"><span>Show:</span>{[{ key: null, title: "All seasons" }, ...groups].map(g => <button key={g.key ?? "all"} type="button" className="gallery-chip" aria-pressed={(filter && groups.some(x => x.key === filter) ? filter : null) === g.key} onClick={() => setFilter(g.key)}>{g.title}</button>)}</div>}
   {shown.map(g => { const open = isOpen(g), count = g.cards.length + (g.key === UNUSED_GROUP ? placeholders.length : 0); return <section key={g.key} className="gallery-group" aria-labelledby={`gallery-group-${g.key}`}>
    <div className="gallery-group-head"><h3 id={`gallery-group-${g.key}`}><button type="button" aria-expanded={open} onClick={() => setToggled(t => ({ ...t, [g.key]: !open }))}><span className="gallery-group-chevron" aria-hidden="true">{open ? "▾" : "▸"}</span>{g.title}</button></h3>{g.status && <span className={seasonStatusClass(g.status)}>{g.status}</span>}<span className="gallery-group-count">{countLabel(count)}</span>{g.key === UNUSED_GROUP && <span className="gallery-group-note">New uploads land here until a design uses them</span>}</div>
    {open && <ul className="gallery-grid">{g.key === UNUSED_GROUP && placeholders}{g.cards.map(card)}</ul>}
   </section>; })}
  </>}
  {deleting && <Modal title={`Delete ${deleting.name}?`} onClose={() => setDeleting(null)} busy={busy}>
   <img className="gallery-delete-preview" src={sizedUrl(deleting.url, "preview")} alt="" />
   {deleting.usage.length ? <><p>This artwork is removed from these designs, which are left without that side’s artwork until you choose new artwork:</p><ul className="gallery-usage">{deleting.usage.map(u => <li key={`${u.designId}:${u.side}`}>{u.seasonName} · {u.styleName} · {u.designName} ({u.side})</li>)}</ul></> : <p>This artwork isn’t used by any design.</p>}
   <p className="field-help">Front artwork used in a published season can’t be deleted. Past orders keep their item and design names.</p>
   <ErrorMessage error={error} />
   <div className="dialog-actions"><button className="danger" disabled={busy} onClick={() => void remove(deleting)}>Yes, delete artwork</button><button className="secondary" disabled={busy} onClick={() => setDeleting(null)}>Keep artwork</button></div>
  </Modal>}
 </section>;
}
