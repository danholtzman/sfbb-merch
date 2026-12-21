"use client";
/* eslint-disable @next/next/no-img-element -- Authenticated artwork thumbnails must be fetched directly with the browser session cookie. */
import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "../../components/Modal";
import type { SeasonDesignItem, SeasonDesignsSnapshot, SeasonDesignView } from "../../domain/types";
import { ArtworkChooser } from "../artwork/ArtworkChooser";
import { ArtworkPicker } from "../artwork/ArtworkPicker";
import { useGallery } from "../artwork/gallery-client";
import { ErrorMessage, type SeasonError } from "../seasons/SeasonDialog";
import { catalogRequest } from "./api";
import { sizedUrl } from "../artwork/image-loading";

type Change = { seasonDesignId: string; styleId: string; offered: boolean };
const art = (assetId: string | null) => assetId ? sizedUrl(`/api/assets/${assetId}`, "preview") : null;
/** Loads a season's designs and which items offer them. */
export function useSeasonDesigns(seasonId: string, csrfToken: string, revision = 0) {
 const [snapshot, setSnapshot] = useState<SeasonDesignsSnapshot | null>(null), [error, setError] = useState<SeasonError | null>(null);
 useEffect(() => { let active = true; catalogRequest<SeasonDesignsSnapshot>(csrfToken, `/api/admin/seasons/${seasonId}/designs`).then(s => { if (active) setSnapshot(s); }).catch(e => { if (active) setError(e); }); return () => { active = false; }; }, [seasonId, csrfToken, revision]);
 return { snapshot, setSnapshot, error };
}
const offers = (item: SeasonDesignItem, sd: SeasonDesignView) => item.offers.find(o => o.seasonDesignId === sd.id);
/** Merchandise offered every season can offer only all-seasons designs. */
const canOffer = (item: SeasonDesignItem, sd: SeasonDesignView) => !item.everySeason || sd.allSeasons;
/** All-seasons columns are tinted, with a rule before the first season-only column. */
function columnClass(designs: SeasonDesignView[], i: number, base = "design-col") {
 const sd = designs[i], first = !sd.allSeasons && i > 0 && designs[i - 1].allSeasons;
 return [base, sd.allSeasons && "all-seasons-col", first && "after-all-seasons"].filter(Boolean).join(" ") || undefined;
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The season's designs, set up once: merchandise down the side, designs across the
 * top, and a checkbox for each item that offers each design. Only merchandise whose
 * type has artwork is listed.
 */
/** revision: changes when merchandise is added or removed elsewhere, to reload the grid. */
export function SeasonDesigns({ seasonId, csrfToken, revision = 0, onChanged }: { seasonId: string; csrfToken: string; revision?: number; onChanged: () => Promise<void> }) {
 const { snapshot, setSnapshot, error: loadError } = useSeasonDesigns(seasonId, csrfToken, revision);
 const gallery = useGallery(csrfToken);
 const [error, setError] = useState<SeasonError | null>(null), [busy, setBusy] = useState(false);
 const [adding, setAdding] = useState(false), [offerOnAll, setOfferOnAll] = useState(true), [side, setSide] = useState<"front" | "back">("front"), [shared, setShared] = useState<string | null>(null), [editing, setEditing] = useState<SeasonDesignView | null>(null);
 const [query, setQuery] = useState(""), [typeFilter, setTypeFilter] = useState("all"), [creating, setCreating] = useState(false);
 async function run(work: () => Promise<SeasonDesignsSnapshot>) {
  setBusy(true); setError(null);
  try { setSnapshot(await work()); await onChanged(); return true; }
  catch (e) { setError(e as SeasonError); return false; }
  finally { setBusy(false); }
 }
 const offer = (changes: Change[]) => changes.length ? run(() => catalogRequest(csrfToken, `/api/admin/seasons/${seasonId}/designs/offers`, "POST", { changes })) : Promise.resolve(true);
 if (!snapshot) return <>{loadError ? <ErrorMessage error={loadError} /> : <p>Loading designs…</p>}</>;
 const { designs, items } = snapshot;
 const types = [...new Map(items.map(i => [i.typeId, i.typeName])).entries()];
 const words = query.trim().toLowerCase();
 const shown = items.filter(i => (typeFilter === "all" || i.typeId === typeFilter) && (!words || i.name.toLowerCase().includes(words)));
 const groups = types.map(([id, name]) => ({ id, name, items: shown.filter(i => i.typeId === id) })).filter(g => g.items.length);
 const allFor = (list: SeasonDesignItem[], sds: SeasonDesignView[]) => list.flatMap(item => sds.filter(sd => !offers(item, sd) && canOffer(item, sd)).map(sd => ({ seasonDesignId: sd.id, styleId: item.id, offered: true })));
 // Artwork that would repeat an existing design, given the side and shared artwork chosen.
 const other = side === "front" ? "back" : "front";
 const repeats = new Map(designs.flatMap(d => { const mine = side === "front" ? d.frontArtworkId : d.backArtworkId, theirs = side === "front" ? d.backArtworkId : d.frontArtworkId; return mine && theirs === shared ? [[mine, `Already “${d.name}”`] as [string, string]] : []; }));
 return <section className="season-designs">
  <div className="section-heading season-designs-heading"><div><h2>Season designs</h2><p>Set up this season’s designs once, then check which merchandise offers each one. New merchandise starts with every design checked. Designs marked <strong>All seasons</strong> appear in every season, and changes to them apply everywhere.</p></div>
   <div className="season-designs-actions"><button type="button" className="primary" disabled={busy} onClick={() => { setCreating(true); setError(null); }}>+ New design…</button>
    <button type="button" className="secondary" disabled={busy} onClick={() => { setAdding(true); setError(null); }}>Add several from gallery…</button></div></div>
  <ErrorMessage error={error} />
  {!designs.length ? <div className="empty-designs"><p><strong>No season designs yet.</strong> Add a design with its front and back, or add several at once from the artwork gallery.</p></div>
   : !items.length ? <p>No merchandise with artwork in this season yet. Add merchandise, and it will offer every season design.</p>
   : <>
    <div className="chooser-tools season-design-tools">
     <label className="chooser-search"><span className="visually-hidden">Find merchandise</span><input type="search" placeholder="Find merchandise by name" value={query} onChange={e => setQuery(e.target.value)} /></label>
     {types.length > 1 && <div className="chooser-filters" role="group" aria-label="Merchandise type"><button type="button" aria-pressed={typeFilter === "all"} onClick={() => setTypeFilter("all")}>All types ({items.length})</button>{types.map(([id, name]) => <button type="button" key={id} aria-pressed={typeFilter === id} onClick={() => setTypeFilter(id)}>{name} ({items.filter(i => i.typeId === id).length})</button>)}</div>}
    </div>
    <div className="design-grid-wrap"><table className="design-grid" aria-busy={busy}>
     <thead><tr><th scope="col" className="item-col">Merchandise</th>{designs.map((sd, i) => <th scope="col" key={sd.id} className={columnClass(designs, i)}>
      <span className="design-col-art">{art(sd.frontAssetId) ? <img src={art(sd.frontAssetId)!} alt="Front" title="Front" /> : <span className="no-art" title="No front artwork">No front</span>}
       {art(sd.backAssetId) ? <img src={art(sd.backAssetId)!} alt="Back" title="Back" /> : <span className="no-art" title="No back artwork">No back</span>}</span>
      <span className="design-col-name">{sd.name}</span>
      {sd.allSeasons && <span className="all-seasons-tag" title="Appears in every season">All seasons</span>}
      <span className="design-col-actions"><button type="button" className="text-button link" disabled={busy} onClick={() => { setEditing(sd); setError(null); }} aria-label={`Edit ${sd.name}`}>Edit</button></span>
     </th>)}<th scope="col" className="row-actions-col"><span className="visually-hidden">Actions</span></th></tr></thead>
     <tbody>{groups.map(group => [
      <tr key={group.id} className="type-row"><th scope="rowgroup" colSpan={designs.length + 2}><span><strong>{group.name}</strong> · {group.items.length} item{group.items.length === 1 ? "" : "s"}</span><button type="button" className="text-button link" disabled={busy || !allFor(group.items, designs).length} onClick={() => void offer(allFor(group.items, designs))}>Every {group.name.toLowerCase()}: all designs</button></th></tr>,
      ...group.items.map(item => { const count = designs.filter(sd => offers(item, sd)).length; return <tr key={item.id}>
       <th scope="row" className="item-col"><span className="item-name">{item.name}</span>{item.everySeason && <span className="every-season-tag">Every season</span>}{!!item.colors.length && <span className="swatches" aria-hidden="true">{item.colors.slice(0, 6).map((hex, i) => <i key={i} style={{ background: hex }} />)}</span>}</th>
       {designs.map(sd => { const o = offers(item, sd), last = !!o && item.designCount <= 1, blocked = !o && !canOffer(item, sd), title = o?.locked ? "Used by an order, so this item keeps it" : last ? "Each item needs at least one design" : blocked ? "Offered every season, so it can offer only all-seasons designs" : undefined;
        return <td key={sd.id} className={columnClass(designs, designs.indexOf(sd), "")}><input type="checkbox" className="grid-check" aria-label={`${item.name} offers ${sd.name}`} title={title} checked={!!o} disabled={busy || o?.locked || last || blocked} onChange={e => void offer([{ seasonDesignId: sd.id, styleId: item.id, offered: e.target.checked }])} /></td>; })}
       <td className="row-actions-col"><span className="count">{count} of {designs.length}</span>{count < designs.length && <> · <button type="button" className="text-button link" disabled={busy} onClick={() => void offer(allFor([item], designs))} aria-label={`Offer every design on ${item.name}`}>All</button></>}</td>
      </tr>; })])}</tbody>
    </table></div>
    {!shown.length && <p className="field-help">No merchandise matches.</p>}
   </>}
  <p className="field-help season-designs-help">Only merchandise whose type has artwork is listed. Each column shows the design’s front, then its back. A design used by an order stays on that item.{designs.some(d => d.allSeasons) && " All-seasons designs come first. Each season still chooses which of its merchandise offers them, and each item keeps its own placement."}</p>
  {adding && <ArtworkChooser title="Add season designs" gallery={gallery.items} value={null} seasonId={seasonId} onUpload={file => gallery.upload(file)} onClose={() => setAdding(false)}
   many={{ unavailable: repeats, action: n => n ? `Add ${n} design${n === 1 ? "" : "s"}` : "Add designs",
    note: <div className="add-designs-setup">
     <div className="add-designs-side"><span>Each checked artwork is a design’s</span><div className="chooser-filters" role="group" aria-label="Side of the checked artwork">{(["back", "front"] as const).map(s => <button type="button" key={s} aria-pressed={side === s} onClick={() => setSide(s)}>{s === "back" ? "Back" : "Front"}</button>)}</div></div>
     <p>Each becomes its own design, named after the artwork. Its {other} is the artwork chosen here, or empty if you leave this empty. Edit any design afterwards to change either side.</p>
     <ArtworkPicker label={`${other === "front" ? "Front" : "Back"} for these designs`} optional value={shared} gallery={gallery.items} seasonId={seasonId} onChange={id => setShared(id)} onUpload={file => gallery.upload(file)} />
    </div>,
    options: items.length ? <label className="checkbox-label chooser-option"><input type="checkbox" checked={offerOnAll} onChange={e => setOfferOnAll(e.target.checked)} />Offer on all {items.length} item{items.length === 1 ? "" : "s"}</label> : null,
    onChoose: async ids => { if (await run(() => catalogRequest(csrfToken, `/api/admin/seasons/${seasonId}/designs`, "POST", { artworkIds: ids, side, sharedArtworkId: shared, offerOnAll }))) { setAdding(false); await gallery.reload(); } } }} />}
  {creating && <NewDesignDialog gallery={gallery} seasonId={seasonId} offerOnAllCount={items.length} onClose={() => setCreating(false)}
   onAdd={async ({ offerOnAll: all, ...design }) => { const next = await catalogRequest<SeasonDesignsSnapshot>(csrfToken, `/api/admin/seasons/${seasonId}/designs/new`, "POST", { ...design, offerOnAll: all ?? false }); setSnapshot(next); setCreating(false); await onChanged(); await gallery.reload(); }} />}
  {editing && <SeasonDesignDialog design={editing} items={items} onOfferAll={async () => { if (await offer(allFor(items, [editing]))) setEditing(null); }} gallery={gallery} seasonId={seasonId} csrfToken={csrfToken} onClose={() => setEditing(null)}
   onSaved={async next => { setSnapshot(next); setEditing(null); await onChanged(); await gallery.reload(); }} />}
 </section>;
}

/** Renames a season design or changes its artwork, for every item that offers it; or removes it. */
function SeasonDesignDialog({ design, items, gallery, seasonId, csrfToken, onClose, onSaved, onOfferAll }: { onOfferAll: () => Promise<void>; design: SeasonDesignView; items: SeasonDesignItem[]; gallery: ReturnType<typeof useGallery>; seasonId: string; csrfToken: string; onClose: () => void; onSaved: (snapshot: SeasonDesignsSnapshot) => Promise<void> }) {
 const [name, setName] = useState(design.name), [front, setFront] = useState(design.frontArtworkId), [back, setBack] = useState(design.backArtworkId), [allSeasons, setAllSeasons] = useState(design.allSeasons);
 const [busy, setBusy] = useState(false), [error, setError] = useState<SeasonError | null>(null), [confirm, setConfirm] = useState(false);
 const offering = items.filter(i => offers(i, design));
 // For an all-seasons design: the items in every season that offer it, and the seasons other than this one that keep a copy when it's turned off.
 const everywhere = design.offeredIn.reduce((n, s) => n + s.items, 0), keeping = design.offeredIn.filter(s => s.seasonId !== seasonId);
 const locked = offering.filter(i => offers(i, design)?.locked);
 async function send(method: "PATCH" | "DELETE", body: unknown) {
  setBusy(true); setError(null);
  try { await onSaved(await catalogRequest<SeasonDesignsSnapshot>(csrfToken, `/api/admin/season-designs/${design.id}`, method, body)); }
  catch (e) { setError(e as SeasonError); } finally { setBusy(false); }
 }
 function submit(event: FormEvent) {
  event.preventDefault();
  void send("PATCH", { expectedVersion: design.version, seasonId, name, frontArtworkId: front, backArtworkId: back, allSeasons });
 }
 if (confirm) return <Modal title={`Remove ${design.name}?`} onClose={onClose} busy={busy}>
  <p>“{design.name}” is removed from {design.allSeasons ? (everywhere ? `every season and from the ${plural(everywhere, "item")} that ${everywhere === 1 ? "offers" : "offer"} it` : "every season") : offering.length ? `the season and from the ${plural(offering.length, "item")} that ${offering.length === 1 ? "offers" : "offer"} it` : "this season"}, with its placements. Its artwork stays in the gallery.</p>
  {!!locked.length && <p className="form-error">{locked.map(i => i.name).join(", ")} {locked.length === 1 ? "has" : "have"} orders for this design, so it can’t be removed.</p>}
  <ErrorMessage error={error} />
  <div className="dialog-actions"><button type="button" className="danger" disabled={busy || !!locked.length} onClick={() => void send("DELETE", { expectedVersion: design.version, seasonId })}>{busy ? "Removing…" : "Yes, remove design"}</button><button type="button" className="secondary" disabled={busy} onClick={() => setConfirm(false)}>Keep design</button></div>
 </Modal>;
 return <Modal title={`Edit ${design.name}`} onClose={onClose} busy={busy}><form onSubmit={submit}><fieldset disabled={busy}>
  <p className="field-help season-design-reach">{design.allSeasons && allSeasons ? (everywhere ? `Changes apply in every season, to the ${plural(everywhere, "item")} that ${everywhere === 1 ? "offers" : "offer"} this design. Each item keeps its own placement.` : "Changes apply in every season. No merchandise offers this design yet.") : offering.length ? `Changes apply to the ${plural(offering.length, "item")} that ${offering.length === 1 ? "offers" : "offer"} this design. Each item keeps its own placement.` : "No merchandise offers this design yet."}
   {offering.length < items.length && <> <button type="button" className="text-button link inline-link" onClick={async () => { setBusy(true); try { await onOfferAll(); } finally { setBusy(false); } }}>Offer on all {items.length} items</button></>}</p>
  <label>Design name<input required maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
  {!front && <p className="field-help">Front artwork is needed before the season is published.</p>}
  <div className="artwork-slots">
   <ArtworkPicker label="Front artwork" value={front} assetId={front === design.frontArtworkId ? design.frontAssetId : null} gallery={gallery.items} seasonId={seasonId} context={name} onChange={id => setFront(id)} onUpload={file => gallery.upload(file)} />
   <ArtworkPicker label="Back artwork" optional value={back} assetId={back === design.backArtworkId ? design.backAssetId : null} gallery={gallery.items} seasonId={seasonId} context={name} onChange={id => setBack(id)} onUpload={file => gallery.upload(file)} />
  </div>
  <AllSeasonsOption checked={allSeasons} onChange={setAllSeasons} help="Appears in every season’s designs, including seasons you create later. Each season checks which merchandise offers it." />
  {design.allSeasons && !allSeasons && <p className="all-seasons-warning">After saving, “{design.name}” stays in this season{keeping.length ? <>{" "}and in the {plural(keeping.length, "other season")} where merchandise offers it: <strong>{keeping.map(s => s.name).join(", ")}</strong>. Each keeps its own copy, so later edits change only that season</> : ""}. It leaves the other seasons’ design lists.</p>}
  {!design.allSeasons && allSeasons && <p className="field-help">After saving, it appears in every season. Another season’s design with the same name and artwork becomes this one.</p>}
 </fieldset><ErrorMessage error={error} />
  <div className="dialog-actions"><button className="primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save design"}</button><button className="secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="danger delete-season" type="button" disabled={busy} onClick={() => { setConfirm(true); setError(null); }}>Remove design</button></div>
 </form></Modal>;
}

/**
 * The season designs an item offers, as a checklist. Collapsed, it shows a summary
 * with a "Choose which…" link; expanded (or always, with expanded), one row per design.
 */
export function SeasonDesignChecklist({ designs, checked, disabled = false, expanded: alwaysOpen = false, locked = [], lastId, keepOne = false, onToggle }: {
 /** keepOne: the item has no other designs, so "Uncheck all" leaves the first one checked. */ keepOne?: boolean;
 designs: SeasonDesignView[]; checked: string[]; disabled?: boolean; expanded?: boolean;
 /** Designs that can't be unchecked, with the reason. */ locked?: Array<{ id: string; reason: string }>; lastId?: string;
 onToggle: (id: string, on: boolean) => void;
}) {
 const [open, setOpen] = useState(alwaysOpen);
 const count = designs.filter(d => checked.includes(d.id)).length;
 const removable = designs.filter(d => checked.includes(d.id) && !locked.some(l => l.id === d.id));
 const toUncheck = keepOne && removable.length === count ? removable.slice(1) : removable;
 const summary = count === designs.length ? `All ${designs.length} season design${designs.length === 1 ? "" : "s"}` : `${count} of ${designs.length} season designs`;
 return <div className="season-pick">
  {!open && <div className="season-pick-art" aria-hidden="true">{designs.filter(d => checked.includes(d.id)).slice(0, 16).map(d => { const shown = art(d.backAssetId) ?? art(d.frontAssetId); return shown ? <img key={d.id} src={shown} alt="" /> : <span key={d.id} className="no-art" />; })}</div>}
  <div className="season-pick-row"><strong>{summary}</strong>{open ? <span className="season-pick-actions"><button type="button" className="text-button link" disabled={disabled || count === designs.length} onClick={() => { for (const d of designs) if (!checked.includes(d.id)) onToggle(d.id, true); }}>Check all</button><button type="button" className="text-button link" disabled={disabled || !toUncheck.length} title={keepOne && removable.length === count && count ? "Each item needs at least one design, so the first stays checked" : undefined} onClick={() => { for (const d of toUncheck) onToggle(d.id, false); }}>Uncheck all</button>{!alwaysOpen && <button type="button" className="text-button" onClick={() => setOpen(false)}>Done choosing</button>}</span>
   : <button type="button" className="text-button link" disabled={disabled} onClick={() => setOpen(true)}>Choose which…</button>}</div>
  {open && <ul className="season-pick-list">{designs.map(d => { const on = checked.includes(d.id), lock = locked.find(l => l.id === d.id)?.reason ?? (on && lastId === d.id ? "Each item needs at least one design" : undefined);
   return <li key={d.id}><label className="check-card"><input type="checkbox" checked={on} disabled={disabled || (on && !!lock)} title={on ? lock : undefined} onChange={e => onToggle(d.id, e.target.checked)} />
    {art(d.frontAssetId) ? <img src={art(d.frontAssetId)!} alt="" /> : <span className="no-art" />}{art(d.backAssetId) && <img className="back" src={art(d.backAssetId)!} alt="" />}
    <span><strong>{d.name}</strong><small>{on && lock ? lock : `${d.allSeasons ? "All seasons · " : ""}${d.backArtworkId ? "Front and back" : "Front only"}`}</small></span></label></li>; })}</ul>}
 </div>;
}

export type NewDesign = { name: string; frontArtworkId: string | null; backArtworkId: string | null; offerOnAll?: boolean; allSeasons: boolean };
/** The "Use in all seasons" checkbox, with what it means. */
function AllSeasonsOption({ checked, onChange, help }: { checked: boolean; onChange: (on: boolean) => void; help: string }) {
 return <label className={`all-seasons-option${checked ? " on" : ""}`}><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /><span><strong>Use in all seasons</strong><small>{help}</small></span></label>;
}
/**
 * A new season design, with its front and back each chosen here; neither side is
 * filled in for you. offerOnAllCount offers a checkbox to put it on every item.
 */
export function NewDesignDialog({ gallery, seasonId, offerOnAllCount = 0, onClose, onAdd }: { gallery: ReturnType<typeof useGallery>; seasonId: string; offerOnAllCount?: number; onClose: () => void; onAdd: (design: NewDesign) => Promise<void> }) {
 const [name, setName] = useState(""), [front, setFront] = useState<string | null>(null), [back, setBack] = useState<string | null>(null), [offerOnAll, setOfferOnAll] = useState(false), [allSeasons, setAllSeasons] = useState(false);
 const [busy, setBusy] = useState(false), [error, setError] = useState<SeasonError | null>(null);
 // Until a name is typed, the design takes the name of the first artwork chosen.
 const pick = (set: (id: string | null) => void) => (id: string | null) => { set(id); if (id && !name.trim()) setName(gallery.items?.find(a => a.id === id)?.name ?? ""); };
 async function submit(event: FormEvent) {
  event.preventDefault(); setBusy(true); setError(null);
  try { await onAdd({ name: name.trim(), frontArtworkId: front, backArtworkId: back, allSeasons, ...(offerOnAllCount ? { offerOnAll } : {}) }); }
  catch (e) { setError(e as SeasonError); } finally { setBusy(false); }
 }
 return <Modal title="New design" onClose={onClose} busy={busy}><form onSubmit={submit}><fieldset disabled={busy}>
  <p className="field-help">Choose this design’s front and back. Leave the back empty for nothing printed there.</p>
  <div className="artwork-slots">
   <ArtworkPicker label="Front artwork" value={front} gallery={gallery.items} seasonId={seasonId} context={name || "New design"} onChange={pick(setFront)} onUpload={file => gallery.upload(file)} />
   <ArtworkPicker label="Back artwork" optional value={back} gallery={gallery.items} seasonId={seasonId} context={name || "New design"} onChange={pick(setBack)} onUpload={file => gallery.upload(file)} />
  </div>
  {!front && <p className="field-help">Front artwork is needed before the season is published.</p>}
  <label>Design name<input required maxLength={60} value={name} placeholder="Named after the artwork you choose" onChange={e => setName(e.target.value)} /></label>
  {!!offerOnAllCount && <label className="checkbox-label"><input type="checkbox" checked={offerOnAll} onChange={e => setOfferOnAll(e.target.checked)} />Offer on all {offerOnAllCount} item{offerOnAllCount === 1 ? "" : "s"}</label>}
  <AllSeasonsOption checked={allSeasons} onChange={setAllSeasons} help="Also adds it to every other season’s designs, and to seasons you create later." />
 </fieldset><ErrorMessage error={error} />
  <div className="dialog-actions"><button className="primary" type="submit" disabled={busy || !name.trim()}>{busy ? "Adding…" : "Add design"}</button><button className="secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button></div>
 </form></Modal>;
}
