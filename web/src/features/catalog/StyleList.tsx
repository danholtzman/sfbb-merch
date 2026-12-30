"use client";
import { useEffect, useState } from "react";
import { PlacementEditor, type PlacementTarget } from "../artwork/PlacementEditor";
import { notifyPreviewChange } from "../artwork/preview-events";
import { CompositePreview } from "../artwork/ShirtComposite";
import { formatUsd } from "../../domain/money";
import { priceRange } from "../../domain/pricing";
import { normalizedName } from "../../domain/schemas";
import type { MerchGroupView, MerchTypeView } from "../../domain/types";
import { MerchTypesDialog } from "../merch-types/MerchTypesDialog";
import type { CatalogStyle, CatalogSnapshot } from "./service";
import { catalogRequest, notifyCatalogChange } from "./api";
import { CreateStyleDialog } from "./CreateStyleDialog";
import { StyleDialog } from "./StyleDialog";
import { SeasonDesigns } from "./SeasonDesigns";
import { GroupDialog } from "./GroupDialog";
import { groupSwatches } from "./groups";
import { filterStyles, typesInUse } from "./style-filter";
import { ErrorMessage, type SeasonError } from "../seasons/SeasonDialog";
import type { SeasonChoice } from "./StyleSeasons";
function StylePreview({ style, revision, choice, onChoice, onEdit }: { style: CatalogStyle; revision: number; choice?: {colorId:string;designId:string}; onChoice:(choice:{colorId:string;designId:string})=>void; onEdit:(target:PlacementTarget)=>void }) {
 const colorId=choice?.colorId ?? style.colors[0]?.id, designId=choice?.designId ?? style.designs[0]?.id;
 const color = style.colors.find(c => c.id === colorId) ?? style.colors[0];
 const available = style.designs;
 const selected = available.find(s => s.id === designId) ?? available[0];
 const sides = color && style.backPhotoColorIds?.includes(color.id) ? ["front", "back"] as const : ["front"] as const;
 // Merchandise without artwork shows its blank product with nothing to place.
 if (!style.supportsArtwork) return <><div className="preview-selectors">{style.colors.length > 1 && <label>Preview color<select value={color?.id ?? ""} onChange={e => onChoice({colorId:e.target.value,designId:""})}>{style.colors.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}</div>
  <div className="style-previews">{sides.map(side => <div className="style-preview" key={side}>{color && <CompositePreview styleId={style.id} designId={null} colorId={color.id} side={side} revision={revision + style.version} label={`${style.name}, ${color.name}, ${side}`} />}<div className="preview-caption"><strong>{side.toUpperCase()}</strong><span>No artwork</span></div></div>)}</div>
 </>;
 return <><div className="preview-selectors">{style.colors.length > 1 && <label>Preview color<select value={color?.id ?? ""} onChange={e => onChoice({colorId:e.target.value,designId:selected?.id ?? ""})}>{style.colors.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}{available.length > 1 && <label>Preview design<select value={selected?.id ?? ""} onChange={e => onChoice({colorId:color?.id ?? "",designId:e.target.value})}>{available.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}</div>
  <div className="style-previews">{sides.map(side => <div className="style-preview" key={side}>{selected && color && <button className="preview-open" aria-label={`Edit ${side} preview for ${style.name}`} onClick={()=>onEdit({styleId:style.id,designId:selected.id,colorId:color.id,side})}><CompositePreview styleId={style.id} designId={selected.id} colorId={color.id} side={side} revision={revision + style.version} label={`${style.name}, ${color.name}, ${side}`} /></button>}<div className="preview-caption"><strong>{side.toUpperCase()}</strong>{selected && color && <button className="preview-edit" aria-label={`Edit ${side} placement for ${style.name}`} onClick={()=>onEdit({styleId:style.id,designId:selected.id,colorId:color.id,side})}>Edit ↗</button>}<span>{selected?.[side === "front" ? "frontAssetId" : "backAssetId"] ? "" : `No ${side} artwork chosen`}</span></div></div>)}</div>
 </>;
}
export function StyleList({ seasonId, seasons, csrfToken, onCatalogChanged }: { seasonId: string; seasons: SeasonChoice[]; csrfToken: string; onCatalogChanged: () => Promise<unknown> }) {
 const seasonName = seasons.find(s => s.id === seasonId)?.name ?? "this season";
 const [view, setView] = useState<"items" | "designs">("items"), [afterAdd, setAfterAdd] = useState<string | null>(null);
 const [placement,setPlacement]=useState<PlacementTarget | null>(null), [choices,setChoices]=useState<Record<string,{colorId:string;designId:string}>>({});
 const [revision, setRevision] = useState(0);
 const [catalog, setCatalog] = useState<CatalogSnapshot | null>(null), [error, setError] = useState<SeasonError | null>(null), [dialog, setDialog] = useState<string | null>(null);
 const [types, setTypes] = useState<MerchTypeView[] | null>(null);
 const [grouping, setGrouping] = useState<MerchGroupView | "new" | null>(null), [expanded, setExpanded] = useState<string[]>([]);
 const [search, setSearch] = useState(""), [typeFilter, setTypeFilter] = useState<string | null>(null);
 useEffect(() => { let active = true; Promise.all([catalogRequest<CatalogSnapshot>(csrfToken, `/api/admin/seasons/${seasonId}/catalog`), catalogRequest<MerchTypeView[]>(csrfToken, "/api/admin/merch-types")]).then(([data, list]) => { if (active) { setCatalog(data); setTypes(list); } }).catch(e => { if (active) setError(e); }); return () => { active = false; }; }, [seasonId, csrfToken]);
 async function refreshTypes() {
  // Type names appear on every merchandise card.
  const [list, next] = await Promise.all([catalogRequest<MerchTypeView[]>(csrfToken, "/api/admin/merch-types"), catalogRequest<CatalogSnapshot>(csrfToken, `/api/admin/seasons/${seasonId}/catalog`)]);
  setTypes(list); setCatalog(next); await onCatalogChanged();
 }
 async function refreshArtwork() {
  const next = await catalogRequest<CatalogSnapshot>(csrfToken, `/api/admin/seasons/${seasonId}/catalog`);
  setCatalog(next); notifyPreviewChange({}); setRevision(r => r + 1); await onCatalogChanged();
 }
 async function updated(style: CatalogStyle) {
  setCatalog(previous => previous && { ...previous, styles: previous.styles.map(s => s.id === style.id ? style : s) });
  notifyPreviewChange({styleId:style.id});
  notifyCatalogChange({ seasonId, styleId: style.id, removedColorIds: style.removedColorIds, removedDesignIds: style.removedDesignIds });
  await onCatalogChanged();
 }
 async function created(style: CatalogStyle) {
  setCatalog(previous => previous && { ...previous, styles: [...previous.styles, style] }); setDialog(null);
  // New merchandise with designs goes straight to placing its artwork, once for every design.
  const design = style.designs.find(d => d.frontArtworkId), color = style.colors[0];
  if (style.supportsArtwork && design && color) { setAfterAdd(`${style.name} added with ${style.colors.length} color${style.colors.length === 1 ? "" : "s"} and ${style.designs.length} design${style.designs.length === 1 ? "" : "s"}. Check where the artwork sits on it${style.designs.some(d => d.backArtworkId) ? ". Place the front, then switch View to Back if this item has back photos" : ""}.`); setPlacement({ styleId: style.id, designId: design.id, colorId: color.id, side: "front" }); }
  await refreshTypeCounts(); await onCatalogChanged();
 }
 /** Offers a skipped every-season item in this season again. */
 async function offerHere(style: CatalogStyle) {
  setError(null);
  try { await updated(await catalogRequest<CatalogStyle>(csrfToken, `/api/admin/styles/${style.id}/seasons`, "PATCH", { expectedVersion: style.version, seasonId, offered: true })); }
  catch (e) { setError(e as SeasonError); }
 }
 async function refreshTypeCounts() { setTypes(await catalogRequest<MerchTypeView[]>(csrfToken, "/api/admin/merch-types")); }
 async function deleted(id: string) { setCatalog(previous => previous && { groups: previous.groups.map(g => ({ ...g, styleIds: g.styleIds.filter(s => s !== id) })).filter(g => g.styleIds.length > 1), styles: previous.styles.filter(s => s.id !== id) }); notifyCatalogChange({ seasonId, styleId: id, deletedStyleId: id }); setDialog(null); await refreshTypeCounts(); await onCatalogChanged(); }
 const isSkipped = (style: CatalogStyle) => style.everySeason && !style.offeredSeasonIds.includes(seasonId);
 const priceText = (style: CatalogStyle) => { const r = priceRange(style); return r.min === r.max ? formatUsd(r.min) : `${formatUsd(r.min)}–${formatUsd(r.max)}`; };
 /** Matching items, and every item of a group whose name matches. */
 function searchStyles() {
  const all = catalog?.styles ?? [], found = new Set(filterStyles(all, search, activeType)), words = search.trim().toLowerCase();
  const named = words ? (catalog?.groups ?? []).filter(g => g.name.toLowerCase().includes(words)).flatMap(g => g.styleIds) : [];
  return all.filter(s => found.has(s) || (named.includes(s.id) && (!activeType || s.typeId === activeType)));
 }
 const seasonTags = (style: CatalogStyle) => style.everySeason && <p className="season-tags"><span className="every-season-tag">Every season</span>{isSkipped(style) && <><span className="skipped-tag">Skipped this season</span><button type="button" className="text-button" onClick={() => void offerHere(style)}>Offer it in {seasonName}</button></>}</p>;
 const preview = (style: CatalogStyle) => <StylePreview style={style} revision={revision} choice={choices[style.id]} onChoice={choice=>setChoices(previous=>({...previous,[style.id]:choice}))} onEdit={target => { setAfterAdd(null); setPlacement(target); }} />;
 function itemSection(style: CatalogStyle) {
  return <article className={`style-section${isSkipped(style) ? " skipped" : ""}`} key={style.id}><div className="style-heading"><h3>{style.name}</h3><span className="type-chip">{style.typeName}</span><strong>{priceText(style)}</strong><button className="secondary" onClick={() => setDialog(style.id)}>Manage merchandise</button></div><div className="style-meta">{style.description && <p>{style.description}</p>}<p className="style-facts">{(style.hasColors || style.hasSizes) && <span>{[style.hasColors && style.colors.map(c => c.name).join(" · "), style.hasSizes && style.sizes.map(s => s.label).join(" · ")].filter(Boolean).join(" / ")}</span>}{style.productCode && <span>Product code {style.productCode}</span>}{style.personalization && <span>Members can add {style.personalization.label.toLowerCase()} (up to {style.personalization.maxLength} characters{style.personalization.required ? ", required" : ""}{style.personalization.priceCents > 0 && `, +${formatUsd(style.personalization.priceCents)}`}).</span>}{style.manufacturerUrl && <span><a href={style.manufacturerUrl} target="_blank" rel="noopener noreferrer">View manufacturer details ↗</a></span>}</p>{seasonTags(style)}</div>{preview(style)}</article>;
 }
 /** A group's items together, with the colors members see. Each item's previews open on request. */
 function groupBox(group: MerchGroupView, members: CatalogStyle[]) {
  const all = group.styleIds.flatMap(id => catalog?.styles.find(s => s.id === id) ?? []), offered = all.filter(s => !isSkipped(s));
  const { shown: colors, hidden } = groupSwatches(offered, group.colorIds);
  return <section className="group-box" key={group.id} aria-label={`Group ${group.name}`}>
   <div className="group-top"><div className="style-heading"><h3>{group.name}</h3><span className="group-tag">{all.length} items, one shop card</span><button className="secondary" onClick={() => setGrouping(group)}>Manage group</button></div>
    <p>Members see one card. Its name and manufacturer link follow the color they pick:</p>
    <div className="group-dots">{colors.map(c => <span key={c.color.id}><i style={{ backgroundColor: c.color.hex }} />{c.color.name}</span>)}</div></div>
   {members.map(style => {
    const open = expanded.includes(style.id), previewId = `previews-${style.id}`;
    return <article className={`style-section group-member${isSkipped(style) ? " skipped" : ""}`} key={style.id}><div className="style-heading"><h3>{style.name}</h3><strong>{priceText(style)}</strong><button className="secondary" aria-expanded={open} aria-controls={previewId} onClick={() => setExpanded(ids => open ? ids.filter(id => id !== style.id) : [...ids, style.id])}>{open ? "Hide preview" : "Preview"}</button><button className="secondary" onClick={() => setDialog(style.id)}>Manage merchandise</button></div>
     <div className="style-meta"><p className="style-facts">{style.hasSizes && <span>{style.sizes.map(s => s.label).join(" · ")}</span>}{style.productCode && <span>Product code {style.productCode}</span>}</p>
      <div className="group-dots">{style.colors.map(c => { const instead = hidden.some(h => h.color.id === c.id) && colors.find(o => normalizedName(o.color.name) === normalizedName(c.name)); return <span key={c.id}><i style={{ backgroundColor: c.hex }} />{instead ? <><s>{c.name}</s> <small>shown from {instead.style.name}</small></> : c.name}</span>; })}</div>{seasonTags(style)}</div>
     <div id={previewId} hidden={!open}>{open && preview(style)}</div></article>;
   })}</section>;
 }
 const editing = catalog?.styles.find(s => s.id === dialog);
 const usedTypes = typesInUse(catalog?.styles ?? [], types ?? []);
 // A type no item uses any more (deleted or changed) stops filtering.
 const activeType = typeFilter && usedTypes.some(t => t.id === typeFilter) ? typeFilter : null;
 const shown = searchStyles(), filtering = !!search.trim() || !!activeType;
 const clearFilters = () => { setSearch(""); setTypeFilter(null); };
 const filters = catalog && catalog.styles.length > 1 && <div className="merch-filters"><input type="search" aria-label="Search merchandise" placeholder="Search merchandise" maxLength={128} value={search} onChange={e => setSearch(e.target.value)} />
  {usedTypes.length > 1 && <div className="gallery-filter" role="group" aria-label="Show merchandise type"><span>Type:</span>{[{ id: null, name: "All types", count: catalog.styles.length }, ...usedTypes].map(t => <button key={t.id ?? "all"} type="button" className="gallery-chip" aria-pressed={activeType === t.id} onClick={() => setTypeFilter(t.id)}>{t.name} <span className="chip-count">{t.count}</span></button>)}</div>}
  {filtering && <p className="merch-filter-count" aria-live="polite">Showing {shown.length} of {catalog.styles.length} items</p>}</div>;
 return <section className="merchandise-panel"><div className="merch-toolbar"><button className="secondary" disabled={!types} onClick={() => setDialog("types")}>Merchandise types</button><button className="secondary" disabled={!catalog || catalog.styles.filter(s => s.hasColors && !catalog.groups.some(g => g.styleIds.includes(s.id))).length < 2} title="Show several items as one card in the shop" onClick={() => setGrouping("new")}>Group items</button><button className="primary" disabled={!catalog || !types} onClick={() => setDialog("new")}>+ Add merchandise</button>
  <div className="view-switch" role="group" aria-label="Show">{(["items", "designs"] as const).map(v => <button type="button" key={v} aria-pressed={view === v} onClick={() => setView(v)}>{v === "items" ? "Items" : "Designs"}</button>)}</div></div><ErrorMessage error={error} />
  {view === "designs" ? <SeasonDesigns seasonId={seasonId} csrfToken={csrfToken} revision={catalog?.styles.length ?? 0} onChanged={refreshArtwork} /> : !catalog ? <p>Loading merchandise…</p> : !catalog.styles.length ? <p>No merchandise yet. Add merchandise to start this collection.</p> : <>{filters}{!shown.length ? <div className="merch-no-match"><p>No merchandise matches{search.trim() ? ` “${search.trim()}”` : ""}{activeType ? ` in ${usedTypes.find(t => t.id === activeType)?.name}` : ""}.</p><button type="button" className="secondary" onClick={clearFilters}>Clear search and filter</button></div> : <div className="style-list">{shown.flatMap(style => { const group = catalog.groups.find(g => g.styleIds.includes(style.id)); if (!group) return [itemSection(style)]; const members = shown.filter(s => group.styleIds.includes(s.id)); return members[0] === style ? [groupBox(group, members)] : []; })}</div>}</>}
  {placement && catalog?.styles.find(s=>s.id===placement.styleId) && <PlacementEditor key={afterAdd ?? "edit"} style={catalog.styles.find(s=>s.id===placement.styleId)!} initial={placement} csrfToken={csrfToken} notice={afterAdd ?? undefined} allDesigns={!!afterAdd} onClose={()=>{setPlacement(null);setAfterAdd(null);}} onSaved={target=>{setChoices(previous=>({...previous,[target.styleId]:{colorId:target.colorId,designId:target.designId}}));setPlacement(null);setAfterAdd(null);void refreshArtwork().catch(e=>setError(e));}} />}
  {grouping && catalog && <GroupDialog group={grouping === "new" ? null : grouping} groups={catalog.groups} styles={catalog.styles} seasonId={seasonId} csrfToken={csrfToken} onClose={() => setGrouping(null)} onSaved={refreshArtwork} />}
  {dialog === "types" && types && <MerchTypesDialog types={types} csrfToken={csrfToken} onClose={() => setDialog(null)} onChanged={refreshTypes} />}
  {dialog === "new" && catalog && types && <CreateStyleDialog types={types} styles={catalog.styles} seasonId={seasonId} seasonName={seasonName} csrfToken={csrfToken} onClose={() => setDialog(null)} onCreated={created} />}
  {editing && catalog && types && <StyleDialog key={editing.id} types={types} style={editing} seasonId={seasonId} seasons={seasons} csrfToken={csrfToken} onClose={() => setDialog(null)} onUpdated={async style => { await updated(style); await refreshTypeCounts(); }} onDeleted={deleted} />}
 </section>;
}
