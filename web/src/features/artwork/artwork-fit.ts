import { loadImage } from "./image-loading";

/** The part of an image that holds visible artwork, in the image's own pixels. */
export type Bounds = { x: number; y: number; width: number; height: number };
/** Where to draw a whole image, as percentages of a square swatch. */
export type ArtworkFit = { left: string; top: string; width: string; height: string };

/** How much of the swatch the visible artwork spans on its longer edge. */
export const ARTWORK_FILL = 0.88;
/** Fainter pixels than this (of 255) are treated as empty, so stray specks don't shrink a design. */
const VISIBLE_ALPHA = 12;
/** Artwork is measured on a copy no larger than this, which is quick and accurate enough for a preview. */
const MEASURE_EDGE = 400;

/** The smallest box around every visible pixel of RGBA data, or null when nothing is visible. */
export function visibleBounds(rgba: ArrayLike<number>, width: number, height: number): Bounds | null {
 let left = width, right = -1, top = height, bottom = -1;
 for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  if (rgba[(y * width + x) * 4 + 3] <= VISIBLE_ALPHA) continue;
  if (x < left) left = x;
  if (x > right) right = x;
  if (y < top) top = y;
  bottom = y;
 }
 return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Sizes and centers an image so its visible part, not its transparent margins, fills the swatch. */
export function fitArtwork(bounds: Bounds, imageWidth: number, imageHeight: number): ArtworkFit {
 const scale = ARTWORK_FILL / Math.max(bounds.width, bounds.height), percent = (share: number) => `${+(share * 100).toFixed(3)}%`;
 return {
  left: percent(0.5 - (bounds.x + bounds.width / 2) * scale), top: percent(0.5 - (bounds.y + bounds.height / 2) * scale),
  width: percent(imageWidth * scale), height: percent(imageHeight * scale),
 };
}

const fits = new Map<string, ArtworkFit>();
/** The fit of an artwork already measured in this page. */
export const knownFit = (url: string) => fits.get(url) ?? null;
/** Loads an artwork and measures its visible part once. Resolves to null, for the default size, if it can't be measured. */
export async function loadArtwork(url: string): Promise<ArtworkFit | null> {
 await loadImage(url);
 const known = fits.get(url); if (known) return known;
 try {
  const image = new Image(); image.src = url; await image.decode();
  const shrink = Math.min(1, MEASURE_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * shrink)); canvas.height = Math.max(1, Math.round(image.naturalHeight * shrink));
  const context = canvas.getContext("2d", { willReadFrequently: true }); if (!context) return null;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const bounds = visibleBounds(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height); if (!bounds) return null;
  const fit = fitArtwork(bounds, canvas.width, canvas.height); fits.set(url, fit); return fit;
 } catch { return null; }
}
