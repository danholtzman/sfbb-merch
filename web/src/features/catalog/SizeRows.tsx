"use client";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { lowerLabel } from "../merch-types/options";
export type SizeDraft = { key: string; id?: string; label: string; price: string };
/** A new size name not yet used, like "Size 4" or "Capacity 3". */
export function nextSizeName(rows: Array<{ label: string }>, label = "Size") {
 const taken = new Set(rows.map(r => r.label.trim().toLowerCase()));
 for (let n = rows.length + 1; ; n++) if (!taken.has(`${label} ${n}`.toLowerCase())) return `${label} ${n}`;
}
/**
 * Size rows: each size's name and its own price. A blank price uses the item's
 * default price. Edits go through the callbacks, so the same rows serve a new
 * item that is saved later and an item whose fields save when they are left.
 * Rows are reordered by dragging their handle, or with the arrow keys on it.
 */
export function SizeRows({ rows, label = "Size", defaultPrice, orderedSizeIds = [], disabled = false, onEdit, onCommit, onUseDefault, onAdd, onRemove, onReorder }: {
 rows: SizeDraft[]; label?: string; defaultPrice: string; orderedSizeIds?: string[]; disabled?: boolean;
 onEdit: (row: SizeDraft, patch: Partial<SizeDraft>) => void; onCommit?: (row: SizeDraft) => void; onUseDefault: (row: SizeDraft) => void;
 onAdd: () => void; onRemove: (row: SizeDraft) => void; onReorder: (rows: SizeDraft[], moved: SizeDraft) => void;
}) {
 const word = lowerLabel(label);
 // While a row is dragged the list shows the order it would drop into.
 const [dragKeys, setDragKeys] = useState<string[] | null>(null), [draggingKey, setDraggingKey] = useState<string | null>(null);
 const rowEls = useRef(new Map<string, HTMLDivElement>());
 const byKey = new Map(rows.map(r => [r.key, r]));
 const shown = dragKeys ? dragKeys.flatMap(k => byKey.get(k) ?? []) : rows;
 function reorder(order: SizeDraft[], moved: SizeDraft) { if (order.some((r, i) => r.key !== rows[i]?.key)) onReorder(order, moved); }
 function startDrag(event: PointerEvent<HTMLButtonElement>, row: SizeDraft) {
  if (disabled || rows.length < 2 || event.button !== 0) return;
  event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
  // Save a name or price still being typed before the row moves.
  (document.activeElement as HTMLElement | null)?.blur?.();
  setDraggingKey(row.key); setDragKeys(rows.map(r => r.key));
 }
 function dragMove(event: PointerEvent<HTMLButtonElement>) {
  if (!draggingKey || !dragKeys) return;
  // The dragged row goes before the first other row whose middle is below the pointer.
  const others = dragKeys.filter(k => k !== draggingKey);
  let index = others.findIndex(k => { const box = rowEls.current.get(k)?.getBoundingClientRect(); return box ? event.clientY < box.top + box.height / 2 : false; });
  if (index < 0) index = others.length;
  const next = [...others.slice(0, index), draggingKey, ...others.slice(index)];
  if (next.some((k, i) => k !== dragKeys[i])) setDragKeys(next);
 }
 function endDrag(cancelled = false) {
  const order = dragKeys?.flatMap(k => byKey.get(k) ?? []), moved = draggingKey ? byKey.get(draggingKey) : undefined;
  setDraggingKey(null); setDragKeys(null);
  if (!cancelled && order && moved && order.length === rows.length) reorder(order, moved);
 }
 function keyMove(event: KeyboardEvent<HTMLButtonElement>, index: number) {
  const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
  if (!offset || disabled) return;
  event.preventDefault();
  const target = index + offset; if (target < 0 || target >= rows.length) return;
  const order = [...rows], [row] = order.splice(index, 1); order.splice(target, 0, row); reorder(order, row);
 }
 const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } };
 return <div className="size-editor">
  <div className="size-editor-head" aria-hidden="true"><span /><span>{label}</span><span>Price</span></div>
  {shown.map((row, i) => {
   const used = !!row.id && orderedSizeIds.includes(row.id), last = rows.length === 1;
   return <div className={row.key === draggingKey ? "size-editor-row dragging" : "size-editor-row"} key={row.key} ref={el => { if (el) rowEls.current.set(row.key, el); else rowEls.current.delete(row.key); }}>
    <button type="button" className="drag-handle" aria-disabled={disabled || last} aria-label={`Reorder ${word} ${row.label || i + 1}`} title={last ? undefined : "Drag to reorder. Arrow keys also move it."} onPointerDown={e => startDrag(e, row)} onPointerMove={dragMove} onPointerUp={() => endDrag()} onPointerCancel={() => endDrag(true)} onKeyDown={e => keyMove(e, i)}><span aria-hidden="true">⠿</span></button>
    <input aria-label={`${label} name ${i + 1}`} required maxLength={40} value={row.label} disabled={disabled} onChange={e => onEdit(row, { label: e.target.value })} onBlur={() => onCommit?.(row)} onKeyDown={onCommit ? blurOnEnter : undefined} />
    <div className="money-input"><span aria-hidden="true">$</span><input aria-label={`Price for ${row.label || `${word} ${i + 1}`}`} type="number" min="0" step="0.01" placeholder={`${/^\d+(\.\d{0,2})?$/.test(defaultPrice) ? Number(defaultPrice).toFixed(2) : defaultPrice} default`} value={row.price} disabled={disabled} onChange={e => onEdit(row, { price: e.target.value })} onBlur={() => onCommit?.(row)} onKeyDown={onCommit ? blurOnEnter : undefined} /></div>
    <span className="size-default">{row.price !== "" && <button type="button" className="text-button link" disabled={disabled} onClick={() => onUseDefault(row)}>Use default</button>}</span>
    {used ? <span className="size-protection" title="Used by an order, including cancelled orders">In orders</span>
     : <button type="button" className="secondary" aria-label={`Remove ${word} ${row.label || i + 1}`} disabled={disabled || last} title={last ? `Keep at least one ${word}.` : undefined} onClick={() => onRemove(row)}>Remove</button>}
   </div>;
  })}
  <button type="button" className="text-button add-color" disabled={disabled || rows.length >= 100} onClick={onAdd}>+ Add {word}</button>
 </div>;
}
