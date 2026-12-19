"use client";
import { useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from "react";
import { Modal } from "../../components/Modal";
import type { MerchTypeView } from "../../domain/types";
import { catalogRequest } from "../catalog/api";
import { ErrorMessage, type SeasonError } from "../seasons/SeasonDialog";
type Draft = { name: string; supportsArtwork: boolean };
const blank: Draft = { name: "", supportsArtwork: true };
const draftOf = (type: MerchTypeView): Draft => ({ name: type.name, supportsArtwork: type.supportsArtwork });
export const artworkSummary = (type: MerchTypeView) => type.supportsArtwork ? "Artwork" : "No artwork";
const countLabel = (count: number) => `${count} item${count === 1 ? "" : "s"}`;
export function MerchTypesDialog({ types, csrfToken, onClose, onChanged }: { types: MerchTypeView[]; csrfToken: string; onClose: () => void; onChanged: () => Promise<void> }) {
 const [editing, setEditing] = useState<MerchTypeView | "new" | null>(null), [confirm, setConfirm] = useState<MerchTypeView | null>(null);
 const [draft, setDraft] = useState<Draft>(blank), [busy, setBusy] = useState(false), [error, setError] = useState<SeasonError | null>(null), [message, setMessage] = useState("");
 async function run(work: () => Promise<void>) { setBusy(true); setError(null); setMessage(""); try { await work(); } catch (e) { setError(e as SeasonError); } finally { setBusy(false); } }
 function open(target: MerchTypeView | "new") { setEditing(target); setDraft(target === "new" ? blank : draftOf(target)); setError(null); setMessage(""); }
 function save(event: FormEvent) {
  event.preventDefault();
  void run(async () => {
   const input = { name: draft.name, supportsArtwork: draft.supportsArtwork };
   const target = editing;
   if (target === "new") await catalogRequest<MerchTypeView>(csrfToken, "/api/admin/merch-types", "POST", input);
   else if (target) await catalogRequest<MerchTypeView>(csrfToken, `/api/admin/merch-types/${target.id}`, "PATCH", { ...input, expectedVersion: target.version });
   await onChanged(); setEditing(null); setMessage(target === "new" ? `Added ${input.name.trim()}` : `Saved ${input.name.trim()}`);
  });
 }
 // While a row is dragged the list shows the order it would drop into.
 const [dragOrder, setDragOrder] = useState<MerchTypeView[] | null>(null), [draggingId, setDraggingId] = useState<string | null>(null);
 const rows = useRef(new Map<string, HTMLLIElement>());
 const shown = dragOrder ?? types;
 function saveOrder(order: MerchTypeView[], moved: MerchTypeView) {
  if (order.every((t, i) => t.id === types[i]?.id)) return;
  void run(async () => { await catalogRequest<MerchTypeView[]>(csrfToken, "/api/admin/merch-types/order", "PUT", { typeIds: order.map(t => t.id) }); await onChanged(); setMessage(`Moved ${moved.name} to position ${order.indexOf(moved) + 1}`); });
 }
 function startDrag(event: PointerEvent<HTMLButtonElement>, type: MerchTypeView) {
  if (busy || event.button !== 0) return;
  event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
  setDraggingId(type.id); setDragOrder(types);
 }
 function dragMove(event: PointerEvent<HTMLButtonElement>) {
  if (!draggingId || !dragOrder) return;
  // The dragged row goes before the first other row whose middle is below the pointer.
  const others = dragOrder.filter(t => t.id !== draggingId);
  let index = others.findIndex(t => { const box = rows.current.get(t.id)?.getBoundingClientRect(); return box ? event.clientY < box.top + box.height / 2 : false; });
  if (index < 0) index = others.length;
  const dragged = dragOrder.find(t => t.id === draggingId)!, next = [...others.slice(0, index), dragged, ...others.slice(index)];
  if (next.some((t, i) => t.id !== dragOrder[i].id)) setDragOrder(next);
 }
 function endDrag(cancelled = false) {
  const order = dragOrder, moved = order?.find(t => t.id === draggingId);
  setDraggingId(null); setDragOrder(null);
  if (!cancelled && order && moved) saveOrder(order, moved);
 }
 function keyMove(event: KeyboardEvent<HTMLButtonElement>, index: number) {
  const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
  if (!offset || busy) return;
  event.preventDefault();
  const target = index + offset; if (target < 0 || target >= types.length) return;
  const order = [...types], [type] = order.splice(index, 1); order.splice(target, 0, type); saveOrder(order, type);
 }
 function remove(type: MerchTypeView) {
  void run(async () => { await catalogRequest(csrfToken, `/api/admin/merch-types/${type.id}`, "DELETE", { expectedVersion: type.version }); await onChanged(); setConfirm(null); setMessage(`Deleted ${type.name}`); });
 }
 if (confirm) return <Modal title={`Delete ${confirm.name}?`} onClose={onClose} busy={busy}>
  <p>Delete the merchandise type “{confirm.name}”? Only types that no merchandise uses can be deleted.</p><ErrorMessage error={error} />
  <div className="dialog-actions"><button className="danger" disabled={busy} onClick={() => remove(confirm)}>Yes, delete type</button><button className="secondary" disabled={busy} onClick={() => { setConfirm(null); setError(null); }}>Keep type</button></div>
 </Modal>;
 if (editing) return <Modal title={editing === "new" ? "Add a merchandise type" : `Edit ${editing.name}`} onClose={onClose} busy={busy}><form onSubmit={save}><fieldset disabled={busy}>
  <label>Type name<input autoFocus required maxLength={40} placeholder="Example: Pajamas" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
  <label className="checkbox-label"><input type="checkbox" checked={draft.supportsArtwork} disabled={editing !== "new" && editing.styleCount > 0} onChange={e => setDraft({ ...draft, supportsArtwork: e.target.checked })} />Supports artwork</label>
  <p className="field-help">{editing !== "new" && editing.styleCount > 0 ? `${countLabel(editing.styleCount)} use${editing.styleCount === 1 ? "s" : ""} this type, so this setting is locked.` : "Merchandise of this type can show season artwork. Turn this off for items such as plain bottles or bags."}</p>
 </fieldset><ErrorMessage error={error} />
  <div className="dialog-actions"><button className="primary" type="submit" disabled={busy}>{busy ? "Saving…" : editing === "new" ? "Add type" : "Save type"}</button><button className="secondary" type="button" disabled={busy} onClick={() => { setEditing(null); setError(null); }}>Back to types</button></div>
 </form></Modal>;
 return <Modal title="Merchandise types" onClose={onClose} busy={busy}>
  <p>Types apply to every season. Each merchandise item belongs to one type. Personalization is set on each item. Drag types to set the order of the tabs in the shop.</p>
  <ul className="merch-type-list">{shown.map((type, index) => <li key={type.id} ref={el => { if (el) rows.current.set(type.id, el); else rows.current.delete(type.id); }} className={type.id === draggingId ? "dragging" : undefined}><button type="button" className="drag-handle" aria-disabled={busy} aria-label={`Reorder ${type.name}`} title="Drag to reorder. Arrow keys also move it." onPointerDown={e => startDrag(e, type)} onPointerMove={dragMove} onPointerUp={() => endDrag()} onPointerCancel={() => endDrag(true)} onKeyDown={e => keyMove(e, index)}><span aria-hidden="true">⠿</span></button><div><strong>{type.name}</strong><small>{artworkSummary(type)} · {countLabel(type.styleCount)}</small></div><button className="secondary" disabled={busy} onClick={() => open(type)}>Edit</button><button className="text-button" disabled={busy || type.styleCount > 0 || types.length <= 1} title={type.styleCount > 0 ? "Merchandise uses this type" : undefined} onClick={() => { setConfirm(type); setError(null); }}>Delete</button></li>)}</ul>
  <ErrorMessage error={error} />{message && <p role="status" className="saved-message">{message}</p>}
  <div className="dialog-actions"><button className="primary" disabled={busy} onClick={() => open("new")}>+ Add type</button><button className="secondary" disabled={busy} onClick={onClose}>Done</button></div>
 </Modal>;
}
