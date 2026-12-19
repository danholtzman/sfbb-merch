/** Asset URLs come in two sizes: a smaller copy for cards and thumbnails, and the original for zoom. */
export type ImageSize = "preview" | "full";
export function sizedUrl(url: string, size: ImageSize): string {
 if (size === "full" || !url.startsWith("/api/assets/")) return url;
 return `${url}${url.includes("?") ? "&" : "?"}size=preview`;
}
const loads = new Map<string, Promise<void>>(), loaded = new Set<string>();
/** True when an image has already been downloaded and decoded in this page. */
export const isLoaded = (url: string | null | undefined) => !!url && loaded.has(url);
/** Downloads and decodes an image once, so swapping it into view is instant. A failed load still resolves, and is retried next time. */
export function loadImage(url: string): Promise<void> {
 let load = loads.get(url);
 if (!load) {
  const image = new Image(); image.decoding = "async"; image.src = url;
  load = image.decode().then(() => { loaded.add(url); }, () => { loads.delete(url); });
  loads.set(url, load);
 }
 return load;
}
export const loadImages = (urls: (string | null | undefined)[]) => Promise.all(urls.filter((url): url is string => !!url).map(loadImage)).then(() => undefined);
