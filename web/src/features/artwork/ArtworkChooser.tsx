"use client";
/* eslint-disable @next/next/no-img-element -- Authenticated gallery thumbnails must be fetched directly with the browser session cookie. */
import { useState, type ReactNode } from "react";
import { Modal } from "../../components/Modal";
import type { ArtworkView } from "../../domain/types";
import { sizedUrl } from "./image-loading";
import { UploadSpinner } from "../../components/UploadSpinner";
const PAGE = 24;
type Filter = "all" | "season" | "unused";
/** Items that use an artwork, counted once each. */
export function usageCount(artwork: ArtworkView) { return new Set(artwork.usage.map(u => u.styleId)).size; }
export function usageSummary(artwork: ArtworkView) { const n = usageCount(artwork); return n ? `Used on ${n} item${n === 1 ? "" : "s"}` : "Not used yet"; }
/** Checking several artworks at once, such as to add many designs in one go. */
export type ChooseMany = {
 onChoose: (artworkIds: string[]) => Promise<void> | void;
 /** The confirm button's text for this many checked artworks. */
 action: (count: number) => string;
 /** Artwork that can't be checked, with the reason shown on it. */
 unavailable?: Map<string, string>;
 /** Shown above the gallery, such as how the choice is used. */
 note?: ReactNode;
 /** Shown beside the buttons, such as an option for the whole choice. */
 options?: ReactNode;
};
/**
 * Picks gallery artwork in its own dialog, so the editor stays the same size
 * however large the gallery grows: search, filters, sorting and "Show more" paging.
 * With many, several artworks can be checked at once.
 */
export function ArtworkChooser({ title, subtitle, gallery, value, seasonId, onChoose, onUpload, onClose, many }: {
 title: string; subtitle?: string; gallery: ArtworkView[] | null; value: string | null; seasonId?: string;
 onChoose?: (artworkId: string) => Promise<void> | void; onUpload: (file: File) => Promise<ArtworkView>; onClose: () => void; many?: ChooseMany;
}) {
 const [checked, setChecked] = useState<string[]>([]), [working, setWorking] = useState(false);
 const [query, setQuery] = useState(""), [filter, setFilter] = useState<Filter>("all"), [sort, setSort] = useState<"newest" | "name">("newest");
 const [limit, setLimit] = useState(PAGE), [selected, setSelected] = useState<string | null>(value);
 const [uploading, setUploading] = useState(false), [error, setError] = useState("");
 const all = gallery ?? [];
 const inSeason = (a: ArtworkView) => !!seasonId && a.usage.some(u => u.seasonId === seasonId);
 const counts = { all: all.length, season: all.filter(inSeason).length, unused: all.filter(a => !a.usage.length).length };
 const words = query.trim().toLowerCase();
 const matches = all.filter(a => (filter === "all" || (filter === "season" ? inSeason(a) : !a.usage.length)) && (!words || a.name.toLowerCase().includes(words)))
  .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : b.createdAt.localeCompare(a.createdAt));
 const shown = matches.slice(0, limit), chosen = all.find(a => a.id === selected);
 const filters: Array<[Filter, string]> = [["all", "All"], ...(seasonId ? [["season", "This season"] as [Filter, string]] : []), ["unused", "Not used yet"]];
 async function upload(file: File) {
  setUploading(true); setError("");
  try { const artwork = await onUpload(file); setSelected(artwork.id); if (many) setChecked(c => [...c, artwork.id]); setFilter("all"); setQuery(""); }
  catch (e) { setError((e as { message?: string })?.message ?? "Upload failed. Please try again."); }
  finally { setUploading(false); }
 }
 return <Modal title={title} onClose={onClose} busy={uploading} className="artwork-chooser">
  {subtitle && <p className="chooser-subtitle">{subtitle}</p>}
  {many?.note && <div className="chooser-note">{many.note}</div>}
  <div className="chooser-tools">
   <label className="chooser-search"><span className="visually-hidden">Search artwork</span><input type="search" placeholder="Search artwork by name" value={query} onChange={e => { setQuery(e.target.value); setLimit(PAGE); }} /></label>
   <div className="chooser-filters" role="group" aria-label="Show">{filters.map(([key, label]) => <button type="button" key={key} aria-pressed={filter === key} onClick={() => { setFilter(key); setLimit(PAGE); }}>{label} ({counts[key]})</button>)}</div>
   <label className="chooser-sort">Sort<select value={sort} onChange={e => setSort(e.target.value as "newest" | "name")}><option value="newest">Newest first</option><option value="name">Name A–Z</option></select></label>
  </div>
  <div className="chooser-grid" role="group" aria-label="Gallery artwork">
   <label className={`chooser-upload${uploading ? " is-uploading" : ""}`} aria-busy={uploading || undefined}><input type="file" accept="image/png" aria-label="Upload new artwork" disabled={uploading} onChange={async e => { const input = e.currentTarget, file = input.files?.[0]; if (file) { try { await upload(file); } finally { input.value = ""; } } }} />{uploading ? <><UploadSpinner /><b role="status">Uploading…</b><small>Adding to the gallery</small></> : <><span aria-hidden="true">↑</span>Upload new<small>{many ? "PNG, added to the gallery and checked" : "PNG, added to the gallery"}</small></>}</label>
   {many ? shown.map(a => { const reason = many.unavailable?.get(a.id), on = checked.includes(a.id); return <button type="button" key={a.id} className="chooser-item chooser-check" aria-pressed={on} disabled={!!reason || working} onClick={() => setChecked(c => on ? c.filter(id => id !== a.id) : [...c, a.id])}><span className="chooser-tick" aria-hidden="true">✓</span><img src={sizedUrl(a.url, "preview")} alt="" loading="lazy" decoding="async" /><strong>{a.name}</strong><small>{reason ?? usageSummary(a)}</small></button>; })
    : shown.map(a => <button type="button" key={a.id} className="chooser-item" aria-pressed={a.id === selected} onClick={() => setSelected(a.id)} onDoubleClick={() => { void onChoose?.(a.id); }}><img src={sizedUrl(a.url, "preview")} alt="" loading="lazy" decoding="async" /><strong>{a.name}</strong><small>{usageSummary(a)}</small></button>)}
  </div>
  {gallery === null && <p className="field-help">Loading gallery…</p>}
  {gallery !== null && !matches.length && <p className="field-help">{all.length ? "No artwork matches." : "The gallery is empty. Upload artwork to get started."}</p>}
  {error && <p className="form-error" role="alert">{error}</p>}
  <div className="chooser-footer">
   <span className="field-help">{matches.length ? `Showing ${shown.length} of ${matches.length}` : ""}{shown.length < matches.length && <> · <button type="button" className="text-button" onClick={() => setLimit(l => l + PAGE)}>Show more</button></>}</span>
   {many ? <div className="dialog-actions">{many.options}<span className="chooser-selected"><strong>{checked.length} selected</strong>{!!checked.length && <> · <button type="button" className="text-button" onClick={() => setChecked([])}>Clear</button></>}</span><button type="button" className="secondary" disabled={working} onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={!checked.length || uploading || working} onClick={async () => { setWorking(true); try { await many.onChoose(checked); } finally { setWorking(false); } }}>{working ? "Adding…" : many.action(checked.length)}</button></div>
    : <div className="dialog-actions">{chosen && <span className="chooser-selected">Selected: <strong>{chosen.name}</strong></span>}<button type="button" className="secondary" onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={!selected || uploading} onClick={() => { if (selected) void onChoose?.(selected); }}>Use artwork</button></div>}
  </div>
 </Modal>;
}
