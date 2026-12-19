export const MIN_ZOOM = 1, MAX_ZOOM = 4, TAP_ZOOM = 2.5;
export type View = { scale: number; x: number; y: number };
export const fit: View = { scale: 1, x: 0, y: 0 };

/** Keeps the zoomed image covering the frame, so it can never be dragged out of view. */
export function clampView(view: View, width: number, height: number): View {
 const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.scale));
 return { scale, x: Math.min(0, Math.max(width - width * scale, view.x)), y: Math.min(0, Math.max(height - height * scale, view.y)) };
}
/** Zooms to `scale` while keeping the point (px, py) of the frame still. */
export function zoomAt(view: View, scale: number, px: number, py: number, width: number, height: number): View {
 const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale)), ratio = next / view.scale;
 return clampView({ scale: next, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }, width, height);
}
