"use client";
import type { ReactNode } from "react";
import type { ColorInput } from "./colors";
export type ColorDraft = ColorInput & { key: string };
/** A new color name not yet used, like "Color 2". */
export function nextColorName(rows: Array<{ name: string }>) {
 const taken = new Set(rows.map(r => r.name.trim().toLowerCase()));
 for (let n = rows.length + 1; ; n++) if (!taken.has(`color ${n}`)) return `Color ${n}`;
}
/**
 * Color rows: name, swatch and (with photos) each color's front and back product
 * photos. Edits go through the callbacks, so the same layout serves a draft that
 * is saved later and colors that save as soon as a field is left.
 */
export function ColorRows({ rows, orderedColorIds = [], disabled = false, onEdit, onCommit, onAdd, onRemove, photos, extra }: {
 rows: ColorDraft[]; orderedColorIds?: string[]; disabled?: boolean;
 onEdit: (row: ColorDraft, patch: Partial<ColorDraft>) => void; onCommit?: (row: ColorDraft) => void;
 onAdd: () => void; onRemove: (row: ColorDraft) => void; photos?: (row: ColorDraft) => ReactNode;
 /** Shown across the bottom of a color, such as its artwork swaps. */ extra?: (row: ColorDraft) => ReactNode;
}) {
 return <div className="color-editor">{rows.map((row, i) => {
  const used = !!row.id && orderedColorIds.includes(row.id), last = rows.length === 1;
  return <div className={`color-editor-row${photos ? " with-photos" : ""}`} key={row.key}>
   <div className="color-fields">
    <label>Color name<input aria-label={`Color name ${i + 1}`} required maxLength={40} value={row.name} disabled={disabled} onChange={e => onEdit(row, { name: e.target.value })} onBlur={() => onCommit?.(row)} onKeyDown={e => { if (e.key === "Enter" && onCommit) { e.preventDefault(); e.currentTarget.blur(); } }} /></label>
    <label className="swatch-field">Swatch<input aria-label={`Swatch ${i + 1}`} type="color" value={row.hex} disabled={disabled} onChange={e => onEdit(row, { hex: e.target.value })} onBlur={() => onCommit?.(row)} /></label>
    <button type="button" className="text-button muted" aria-label={`Remove color ${i + 1}`} disabled={disabled || used || last} onClick={() => onRemove(row)}>Remove color</button>
    {(used || last) && <p className="color-protection">{used ? "Used by an order, including cancelled orders; can’t be removed." : "Keep at least one color."}</p>}
   </div>
   {photos?.(row)}
   {extra?.(row)}
  </div>;
 })}<button type="button" className="text-button add-color" disabled={disabled || rows.length >= 100} onClick={onAdd}>+ Add color</button></div>;
}
