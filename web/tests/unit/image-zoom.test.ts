import { describe, expect, it } from "vitest";
import { clampView, zoomAt, MAX_ZOOM } from "../../src/features/orders/zoom-view";
describe("product image zoom", () => {
 it("keeps the point under the pointer still while zooming", () => {
  const view = zoomAt({ scale: 1, x: 0, y: 0 }, 2, 100, 50, 400, 300);
  expect(view).toEqual({ scale: 2, x: -100, y: -50 });
  // The frame point (100, 50) still shows content point (100, 50).
  expect((100 - view.x) / view.scale).toBe(100); expect((50 - view.y) / view.scale).toBe(50);
 });
 it("never zooms out past the fitted view or in past the maximum", () => {
  expect(zoomAt({ scale: 2, x: -100, y: -50 }, 0.2, 0, 0, 400, 300)).toEqual({ scale: 1, x: 0, y: 0 });
  expect(zoomAt({ scale: 1, x: 0, y: 0 }, 99, 0, 0, 400, 300).scale).toBe(MAX_ZOOM);
 });
 it("keeps the zoomed image covering the frame when dragged", () => {
  expect(clampView({ scale: 2, x: 50, y: -900 }, 400, 300)).toEqual({ scale: 2, x: 0, y: -300 });
 });
});
