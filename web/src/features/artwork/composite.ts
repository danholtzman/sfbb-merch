import type { Cut, PlacementValues, Side } from "../../domain/types";
export type CompositeSpec = { blankUrl: string | null; artworkUrl: string | null; cut: Cut; color: string; side: Side; placement: PlacementValues };
export const DEFAULT_PLACEMENT: PlacementValues = { x: 50, y: 47.7, width: 25, rotation: 0 };
const number = (n: number) => Number(n.toFixed(6));
export function placementTransform(values: PlacementValues): string {
 return `translate(${number(values.x * 3.2)} ${number(values.y * 3.1)}) rotate(${values.rotation}) scale(${number(values.width * 3.2 / 80)}) translate(-160 -148)`;
}
/** A design's own placement for the color wins, then the color's artwork swap placement, then the color's placement for every design, then the shared placement. */
export function resolvePlacement(shared: PlacementValues | null, override: PlacementValues | null, swap: PlacementValues | null = null, color: PlacementValues | null = null): PlacementValues {
 const value = override ?? swap ?? color ?? shared ?? DEFAULT_PLACEMENT;
 return { x: value.x, y: value.y, width: value.width, rotation: value.rotation };
}
export type CanvasPoint = { x: number; y: number };
export type StoredPlacement = { values: PlacementValues; version: number };
/** swap: set when the color swaps this side's artwork, with the swap's own placement if it has one. */
export type SwapPlacementData = { id: string; fromName: string; toName: string; placement: StoredPlacement | null };
export type PlacementEditorData = { spec: CompositeSpec; shared: StoredPlacement | null; override: StoredPlacement | null; swap?: SwapPlacementData | null; colorWide?: StoredPlacement | null };
export function canvasPoint(rect: { left: number; top: number; width: number; height: number }, x: number, y: number): CanvasPoint {
 const scale = Math.min(rect.width/320,rect.height/310); if (!Number.isFinite(scale) || scale<=0) throw new Error("Canvas is unavailable.");
 return { x:number((x-rect.left-(rect.width-320*scale)/2)/scale), y:number((y-rect.top-(rect.height-310*scale)/2)/scale) };
}
const clamp = (value: number, min: number, max: number) => number(Math.min(max,Math.max(min,value)));
export function nudge(values: PlacementValues, key: string, shift: boolean): PlacementValues {
 const step=shift ? 1 : .2;
 return { ...values, x:clamp(values.x+(key==="ArrowLeft" ? -step : key==="ArrowRight" ? step : 0),0,100), y:clamp(values.y+(key==="ArrowUp" ? -step : key==="ArrowDown" ? step : 0),0,100) };
}
export function movePlacement(values: PlacementValues, from: CanvasPoint, to: CanvasPoint): PlacementValues {
 return { ...values, x:clamp(values.x+(to.x-from.x)/3.2,0,100), y:clamp(values.y+(to.y-from.y)/3.1,0,100) };
}
export function resizePlacement(values: PlacementValues, from: CanvasPoint, to: CanvasPoint): PlacementValues {
 const center={x:values.x*3.2,y:values.y*3.1}, initial=Math.hypot(from.x-center.x,from.y-center.y);
 return initial<.000001 ? { ...values } : { ...values, width:clamp(values.width*Math.hypot(to.x-center.x,to.y-center.y)/initial,5,90) };
}
export function centerPlacement(values: PlacementValues): PlacementValues { return { ...values, x:50 }; }
export function resetPlacement(): PlacementValues { return { ...DEFAULT_PLACEMENT }; }
