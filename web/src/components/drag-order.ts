"use client";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
/**
 * Reorders rows by dragging a handle, or with the arrow keys on it. While a row is dragged,
 * `shown` is the order it would drop into. Spread `handle(row, index)` on each row's handle
 * button and put `rowRef(row)` on the row.
 */
export function useDragOrder<T extends { key: string }>(rows: T[], onReorder: (rows: T[], moved: T) => void, disabled = false) {
 const [dragKeys, setDragKeys] = useState<string[] | null>(null), [draggingKey, setDraggingKey] = useState<string | null>(null);
 const rowEls = useRef(new Map<string, HTMLElement>());
 const byKey = new Map(rows.map(r => [r.key, r]));
 const shown = dragKeys ? dragKeys.flatMap(k => byKey.get(k) ?? []) : rows;
 function reorder(order: T[], moved: T) { if (order.some((r, i) => r.key !== rows[i]?.key)) onReorder(order, moved); }
 function startDrag(event: PointerEvent<HTMLButtonElement>, row: T) {
  if (disabled || rows.length < 2 || event.button !== 0) return;
  event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
  // Save a field still being typed in before the row moves.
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
 return {
  shown, draggingKey,
  rowRef: (row: T) => (el: HTMLElement | null) => { if (el) rowEls.current.set(row.key, el); else rowEls.current.delete(row.key); },
  handle: (row: T, index: number) => ({ onPointerDown: (e: PointerEvent<HTMLButtonElement>) => startDrag(e, row), onPointerMove: dragMove, onPointerUp: () => endDrag(), onPointerCancel: () => endDrag(true), onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => keyMove(e, index) }),
 };
}
