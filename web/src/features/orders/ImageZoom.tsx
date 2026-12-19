"use client";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Modal } from "../../components/Modal";
import type { ReactNode } from "react";
import { ViewToggle, type ProductView } from "./ProductPreview";
import { clampView, zoomAt, fit, MIN_ZOOM, MAX_ZOOM, TAP_ZOOM, type View } from "./zoom-view";

export function ImageZoomDialog({ title, views, view, onView, onClose, resetKey, children }: { title: string; views: ProductView[]; view: ProductView; onView: (view: ProductView) => void; onClose: () => void; resetKey: string; children: ReactNode }) {
 const frame = useRef<HTMLDivElement>(null);
 const [zoom, setZoom] = useState<View>(fit), [zoomedKey, setZoomedKey] = useState(resetKey);
 const pointers = useRef(new Map<number, { x: number; y: number }>());
 const gesture = useRef<{ startX: number; startY: number; moved: boolean; pinch?: { distance: number; scale: number; mid: { x: number; y: number } } } | null>(null);
 const size = () => { const r = frame.current!.getBoundingClientRect(); return { r, w: r.width, h: r.height }; };
 const zoomBy = (factor: number) => { const { w, h } = size(); setZoom(v => zoomAt(v, v.scale * factor, w / 2, h / 2, w, h)); };
 // A new view or color starts fitted, so the whole image is in view first. Resetting while
 // rendering avoids drawing one frame of the new image at the old zoom.
 if (zoomedKey !== resetKey) { setZoomedKey(resetKey); setZoom(fit); }
 useEffect(() => {
  // Wheel and trackpad zoom need a listener that may cancel page scrolling.
  const el = frame.current!;
  const wheel = (event: WheelEvent) => {
   event.preventDefault(); const r = el.getBoundingClientRect();
   setZoom(v => zoomAt(v, v.scale * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)), event.clientX - r.left, event.clientY - r.top, r.width, r.height));
  };
  el.addEventListener("wheel", wheel, { passive: false });
  return () => el.removeEventListener("wheel", wheel);
 }, []);
 function down(event: ReactPointerEvent<HTMLDivElement>) {
  event.currentTarget.setPointerCapture(event.pointerId);
  pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const points = [...pointers.current.values()];
  if (points.length === 1) gesture.current = { startX: event.clientX, startY: event.clientY, moved: false };
  else if (points.length === 2 && gesture.current) gesture.current = { ...gesture.current, moved: true, pinch: { distance: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y), scale: zoom.scale, mid: { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 } } };
 }
 function move(event: ReactPointerEvent<HTMLDivElement>) {
  const last = pointers.current.get(event.pointerId), g = gesture.current; if (!last || !g) return;
  pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const { r, w, h } = size(), points = [...pointers.current.values()];
  if (g.pinch && points.length >= 2) {
   const [a, b] = points, distance = Math.hypot(a.x - b.x, a.y - b.y), pinch = g.pinch, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
   // Zoom about the midpoint of the two fingers, and let moving that midpoint pan the image too.
   const dx = mid.x - pinch.mid.x, dy = mid.y - pinch.mid.y; pinch.mid = mid;
   setZoom(v => zoomAt({ ...v, x: v.x + dx, y: v.y + dy }, pinch.scale * distance / pinch.distance, mid.x - r.left, mid.y - r.top, w, h));
   return;
  }
  if (Math.hypot(event.clientX - g.startX, event.clientY - g.startY) >= 6) g.moved = true;
  if (g.moved) setZoom(v => clampView({ ...v, x: v.x + event.clientX - last.x, y: v.y + event.clientY - last.y }, w, h));
 }
 function up(event: ReactPointerEvent<HTMLDivElement>) {
  if (!pointers.current.delete(event.pointerId)) return;
  const g = gesture.current;
  if (pointers.current.size === 0) {
   gesture.current = null;
   // A tap or click without dragging toggles between the fitted view and a close-up of that spot.
   if (g && !g.moved && event.type === "pointerup") { const { r, w, h } = size(); setZoom(v => v.scale > MIN_ZOOM ? fit : zoomAt(v, TAP_ZOOM, event.clientX - r.left, event.clientY - r.top, w, h)); }
  } else if (g) {
   const [rest] = pointers.current.values();
   gesture.current = { startX: rest.x, startY: rest.y, moved: true };
  }
 }
 const percent = Math.round(zoom.scale * 100), zoomed = zoom.scale > MIN_ZOOM;
 return <Modal title={title} onClose={onClose} className="image-zoom">
  <div ref={frame} className={`zoom-frame${zoomed ? " is-zoomed" : ""}`} data-testid="zoom-frame" data-scale={zoom.scale.toFixed(2)}
   onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
   onKeyDown={event => { if (event.key === "+" || event.key === "=") { event.preventDefault(); zoomBy(1.5); } else if (event.key === "-") { event.preventDefault(); zoomBy(1 / 1.5); } else if (event.key === "0") { event.preventDefault(); setZoom(fit); } }}
   tabIndex={0} aria-label={`${title}, zoomed to ${percent}%. Tap, scroll or pinch to zoom; drag to move.`}>
   <div className="zoom-content" style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` }}>{children}</div>
  </div>
  <div className="zoom-controls">
   {views.length > 1 ? <ViewToggle views={views} view={view} onView={onView} /> : <span />}
   <div className="zoom-buttons">
    <button type="button" aria-label="Zoom out" disabled={zoom.scale <= MIN_ZOOM} onClick={() => zoomBy(1 / 1.5)}>−</button>
    <output aria-live="polite">{percent}%</output>
    <button type="button" aria-label="Zoom in" disabled={zoom.scale >= MAX_ZOOM} onClick={() => zoomBy(1.5)}>+</button>
    <button type="button" className="text-button" disabled={!zoomed} onClick={() => setZoom(fit)}>Reset</button>
   </div>
  </div>
  <p className="field-help zoom-help">Tap or click to zoom in. Drag to look around. Pinch or scroll to zoom further.</p>
 </Modal>;
}
