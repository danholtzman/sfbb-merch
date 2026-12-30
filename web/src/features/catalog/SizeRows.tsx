"use client";
import { useDragOrder } from "../../components/drag-order";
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
 const drag = useDragOrder(rows, onReorder, disabled);
 const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } };
 return <div className="size-editor">
  <div className="size-editor-head" aria-hidden="true"><span /><span>{label}</span><span>Price</span></div>
  {drag.shown.map((row, i) => {
   const used = !!row.id && orderedSizeIds.includes(row.id), last = rows.length === 1;
   return <div className={row.key === drag.draggingKey ? "size-editor-row dragging" : "size-editor-row"} key={row.key} ref={drag.rowRef(row)}>
    <button type="button" className="drag-handle" aria-disabled={disabled || last} aria-label={`Reorder ${word} ${row.label || i + 1}`} title={last ? undefined : "Drag to reorder. Arrow keys also move it."} {...drag.handle(row, i)}><span aria-hidden="true">⠿</span></button>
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
