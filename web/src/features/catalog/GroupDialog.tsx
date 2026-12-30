"use client";
import { useState, type FormEvent } from "react";
import { Modal } from "../../components/Modal";
import { useDragOrder } from "../../components/drag-order";
import { formatUsd } from "../../domain/money";
import { normalizedName } from "../../domain/schemas";
import { priceRange } from "../../domain/pricing";
import type { MerchGroupView } from "../../domain/types";
import { ProductPreview } from "../orders/ProductPreview";
import { ErrorMessage, type SeasonError } from "../seasons/SeasonDialog";
import { catalogRequest } from "./api";
import { groupSwatches } from "./groups";
import type { CatalogStyle } from "./service";

const priceText = (style: CatalogStyle) => { const r = priceRange(style); return r.min === r.max ? formatUsd(r.min) : `From ${formatUsd(r.min)}`; };

/** Groups items into one shop card, or changes a group: its items, the order of its colors, and which item supplies a shared color. */
export function GroupDialog({ group, groups, styles, seasonId, csrfToken, onClose, onSaved }: { group: MerchGroupView | null; groups: MerchGroupView[]; styles: CatalogStyle[]; seasonId: string; csrfToken: string; onClose: () => void; onSaved: () => Promise<void> }) {
 const [name, setName] = useState(group?.name ?? ""), [styleIds, setStyleIds] = useState(group?.styleIds ?? []), [colorIds, setColorIds] = useState(group?.colorIds ?? []);
 const [previewId, setPreviewId] = useState(""), [confirming, setConfirming] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<SeasonError | null>(null);
 const chosen = styleIds.flatMap(id => styles.find(s => s.id === id) ?? []);
 const typeId = chosen[0]?.typeId, { shown, hidden } = groupSwatches(chosen, colorIds);
 const otherGroup = (id: string) => groups.find(g => g.id !== group?.id && g.styleIds.includes(id));
 const drag = useDragOrder(shown.map(s => ({ ...s, key: s.color.id })), rows => setColorIds(rows.map(r => r.color.id)), busy);
 const preview = shown.find(s => s.color.id === previewId) ?? shown[0];
 function toggle(id: string, on: boolean) {
  // Keep the order and choices on screen; the new item's colors join at the end.
  setColorIds(shown.map(s => s.color.id));
  setStyleIds(ids => on ? [...ids, id] : ids.filter(i => i !== id));
 }
 /** Shows a shared color from another of its items, in the same place. */
 function pickColor(from: string, to: string) { setColorIds(shown.map(s => s.color.id === from ? to : s.color.id)); if (preview?.color.id === from) setPreviewId(to); }
 async function run(action: () => Promise<unknown>) {
  setBusy(true); setError(null);
  try { await action(); await onSaved(); onClose(); } catch (e) { setError(e as SeasonError); setBusy(false); }
 }
 function save(event: FormEvent) {
  event.preventDefault();
  if (chosen.length < 2) { setError({ message: "Choose at least two items to group." }); return; }
  const input = { name: name.trim(), styleIds: chosen.map(s => s.id), colorIds: shown.map(s => s.color.id) };
  void run(() => group ? catalogRequest(csrfToken, `/api/admin/groups/${group.id}`, "PATCH", { expectedVersion: group.version, ...input }) : catalogRequest(csrfToken, `/api/admin/seasons/${seasonId}/groups`, "POST", input));
 }
 return <Modal title={group ? `Manage group ${group.name}` : "Group items into one shop card"} onClose={onClose} busy={busy} className="group-dialog"><form onSubmit={save}>
  <div className="group-columns"><fieldset disabled={busy}>
   <section><label>Group name<input required maxLength={60} value={name} onChange={e => setName(e.target.value)} placeholder="Example: Band tees" /></label><p className="field-help">Only admins see this. The shop shows the name of the item each color comes from.</p></section>
   <section role="group" aria-label="Items in this group"><h3>Items in this group</h3><p className="field-help">Items of the same type can be grouped. Each keeps its own name, manufacturer link, price, sizes and photos.</p>
    <div className="group-picks">{styles.map(style => {
     const checked = styleIds.includes(style.id), other = otherGroup(style.id);
     const blocked = checked ? "" : other ? `In the group “${other.name}”` : !style.hasColors ? `${style.typeName} items have no colors to choose` : typeId && style.typeId !== typeId ? `${style.typeName}, a different type` : "";
     return <label key={style.id} className="check-card"><input type="checkbox" checked={checked} disabled={!!blocked} onChange={e => toggle(style.id, e.target.checked)} /><span><strong>{style.name}</strong><small>{blocked || `${style.colors.map(c => c.name).join(", ")} · ${priceText(style)}`}</small></span></label>;
    })}</div></section>
   {chosen.length > 1 && <section><h3>Colors, in shop order</h3><p className="field-help">Drag to reorder, or use the arrow keys on a handle. Members see the first color first.</p>
    <ul className="group-colors">{drag.shown.map((row, i) => {
     const options = [row, ...hidden.filter(h => normalizedName(h.color.name) === normalizedName(row.color.name))].sort((a, b) => chosen.indexOf(a.style) - chosen.indexOf(b.style));
     return <li key={row.key} ref={drag.rowRef(row)} className={`${options.length > 1 ? "shared" : ""}${row.key === drag.draggingKey ? " dragging" : ""}`}>
      <button type="button" className="drag-handle" aria-label={`Reorder ${row.color.name}`} title="Drag to reorder. Arrow keys also move it." {...drag.handle(row, i)}><span aria-hidden="true">⠿</span></button>
      <span className="group-dot" style={{ backgroundColor: row.color.hex }} aria-hidden="true" /><strong>{row.color.name}</strong>
      {options.length < 2 ? <span className="group-from">from {row.style.name}</span> : <div className="group-shared"><p>{options.length === 2 ? "Both items come" : `${options.length} items come`} in {row.color.name}. Members see one, from the item you pick.</p>
       <div className="group-source" role="group" aria-label={`Item for ${row.color.name}`}>{options.map(o => <button key={o.color.id} type="button" aria-pressed={o.color.id === row.color.id} onClick={() => pickColor(row.color.id, o.color.id)}>{o.style.name}</button>)}</div></div>}
     </li>;
    })}</ul></section>}
  </fieldset>
  <aside className="group-preview" aria-label="Shop preview"><small>{preview ? "What members see. Try the colors." : "Choose items to see how members will see them."}</small>{preview && <>
   <div className="product-image"><ProductPreview style={preview.style} color={preview.color} design={preview.style.supportsArtwork ? preview.style.designs[0] ?? null : null} view="front" revision={preview.style.version} /></div>
   <div className="product-head"><h3>{preview.style.name}</h3><strong>{priceText(preview.style)}</strong></div><p>{preview.style.description}</p>
   {preview.style.manufacturerUrl && <p><a href={preview.style.manufacturerUrl} target="_blank" rel="noopener noreferrer">View manufacturer details ↗</a></p>}
   <div className="color-row" role="group" aria-label="Preview color">{shown.map(s => <button key={s.color.id} type="button" className="swatch" style={{ backgroundColor: s.color.hex }} aria-label={s.color.name} aria-pressed={s.color.id === preview.color.id} onClick={() => setPreviewId(s.color.id)} />)}<span>{preview.color.name}</span></div>
  </>}</aside></div>
  <ErrorMessage error={error} />
  {confirming && group ? <div className="inline-confirm"><h4>Ungroup {group.name}?</h4><p>Each item goes back to its own card in the shop. The items and past orders don’t change.</p><div className="dialog-actions"><button type="button" className="danger" disabled={busy} onClick={() => void run(() => catalogRequest(csrfToken, `/api/admin/groups/${group.id}`, "DELETE", { expectedVersion: group.version }))}>Ungroup</button><button type="button" className="secondary" disabled={busy} onClick={() => setConfirming(false)}>Keep group</button></div></div>
   : <div className="dialog-actions"><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save group"}</button><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancel</button>{group && <button type="button" className="text-button danger-text ungroup" disabled={busy} onClick={() => setConfirming(true)}>Ungroup…</button>}</div>}
 </form></Modal>;
}
