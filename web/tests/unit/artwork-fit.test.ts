import { describe, expect, it } from "vitest";
import { fitArtwork, visibleBounds } from "../../src/features/artwork/artwork-fit";

function image(width: number, height: number, alphaAt: (x: number, y: number) => number) {
 const data = new Uint8ClampedArray(width * height * 4);
 for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[(y * width + x) * 4 + 3] = alphaAt(x, y);
 return data;
}
describe("visibleBounds", () => {
 it("finds the artwork inside transparent margins and ignores faint specks", () => {
  const data = image(10, 8, (x, y) => x >= 3 && x <= 6 && y >= 2 && y <= 3 ? 255 : x === 0 && y === 7 ? 5 : 0);
  expect(visibleBounds(data, 10, 8)).toEqual({ x: 3, y: 2, width: 4, height: 2 });
 });
 it("covers an opaque image and reports nothing for an empty one", () => {
  expect(visibleBounds(image(5, 4, () => 255), 5, 4)).toEqual({ x: 0, y: 0, width: 5, height: 4 });
  expect(visibleBounds(image(5, 4, () => 0), 5, 4)).toBeNull();
 });
});
describe("fitArtwork", () => {
 it("scales the visible part to 88% of the swatch and centers it", () => {
  // A 100×50 design in the corner of a 200×200 file: the file is drawn at 176%, so the design spans 88%.
  expect(fitArtwork({ x: 0, y: 0, width: 100, height: 50 }, 200, 200)).toEqual({ left: "6%", top: "28%", width: "176%", height: "176%" });
 });
 it("fits tall artwork by its height", () => {
  expect(fitArtwork({ x: 0, y: 0, width: 50, height: 100 }, 50, 100)).toEqual({ left: "28%", top: "6%", width: "44%", height: "88%" });
 });
});
