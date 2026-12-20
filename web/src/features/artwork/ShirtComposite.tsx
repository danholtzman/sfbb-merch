"use client";
import { useEffect, useState, type ReactNode } from "react";
import { placementTransform, type CompositeSpec } from "./composite";
import { subscribePreviewChanges, affectsPreview } from "./preview-events";
import { isLoaded, loadImage, loadImages, sizedUrl, type ImageSize } from "./image-loading";
/**
 * Draws a product photo with its artwork. `size` "full" (zoom) first shows the smaller copies,
 * which are usually loaded already, and swaps in the originals once they have downloaded.
 */
export function Composite({ spec, label, children, interactive=false, size="full", busy=false }: { spec: CompositeSpec; label: string; children?: ReactNode; interactive?: boolean; size?: ImageSize; busy?: boolean }) {
 const [failedBlank, setFailedBlank] = useState<string | null>(null), [failedArtwork, setFailedArtwork] = useState<string | null>(null);
 const blank = useSharpest(spec.blankUrl, size), artwork = useSharpest(spec.artworkUrl, size);
 return <svg viewBox="0 0 320 310" role={interactive ? "group" : "img"} aria-label={label} aria-busy={busy || undefined} className={`composite-svg${busy ? " is-updating" : ""}`}>
  {spec.blankUrl && blank && failedBlank !== spec.blankUrl ? <image data-blank="true" href={blank} x="0" y="0" width="320" height="310" preserveAspectRatio="xMidYMid meet" onError={() => setFailedBlank(spec.blankUrl)} /> : <g data-no-photo="true"><rect x="0" y="0" width="320" height="310" rx="12" fill="#f1f2f4" style={{ fill: "var(--tile)" }} /><text x="160" y="292" textAnchor="middle" fontSize="14" fontWeight="600" fill="#5f6670" style={{ fill: "var(--muted)" }}>No product photo</text></g>}
  {spec.artworkUrl && artwork && failedArtwork !== spec.artworkUrl && <g transform={placementTransform(spec.placement)}><image data-artwork="true" href={artwork} x="120" y="80" width="80" height="136" preserveAspectRatio="xMidYMid meet" onError={() => setFailedArtwork(spec.artworkUrl)} /></g>}
  {(failedBlank === spec.blankUrl && spec.blankUrl || failedArtwork === spec.artworkUrl && spec.artworkUrl) && <text x="160" y="302" textAnchor="middle" fontSize="11">Image unavailable — upload it again</text>}
  {children}
 </svg>;
}
/** The URL to draw for an image: the requested size, or for "full" the preview until the original is ready. */
export function useSharpest(url: string | null, size: ImageSize): string | null {
 const full = url && sizedUrl(url, "full"), [ready, setReady] = useState<string | null>(() => isLoaded(full) ? full : null);
 useEffect(() => { let active = true; if (size === "full" && full) void loadImage(full).then(() => { if (active) setReady(full); }); return () => { active = false; }; }, [full, size]);
 if (!url) return null;
 return size === "full" && ready !== full ? sizedUrl(url, "preview") : sizedUrl(url, size);
}
/** True while a "full" image is still showing its smaller stand-in. */
export function useSharpening(urls: (string | null | undefined)[], size: ImageSize): boolean {
 const wanted = size === "full" ? urls.filter((u): u is string => !!u).join(" ") : "";
 const [ready, setReady] = useState(() => wanted && wanted.split(" ").every(isLoaded) ? wanted : "");
 useEffect(() => { let active = true; if (wanted) void loadImages(wanted.split(" ")).then(() => { if (active) setReady(wanted); }); return () => { active = false; }; }, [wanted]);
 return !!wanted && ready !== wanted;
}

// Specs already fetched in this page, so returning to a color or design is instant. Any change
// to previews, or the window regaining focus, clears them; open previews then refetch in the background.
const specs = new Map<string, CompositeSpec>();
let watching = false;
function watchChanges() { if (!watching && typeof window !== "undefined") { watching = true; subscribePreviewChanges(() => specs.clear()); } }
const specKey = (styleId: string, designId: string | null, colorId: string, side: string, revision: number) => `${styleId}:${designId}:${colorId}:${side}:${revision}`;
async function fetchSpec(styleId: string, designId: string | null, colorId: string, side: string, revision: number): Promise<CompositeSpec> {
 // Merchandise without artwork is previewed without a set.
 const query = new URLSearchParams({ styleId, ...(designId ? { designId } : {}), colorId, side });
 const response = await fetch(`/api/composites?${query}`, { cache: "no-store" }); if (!response.ok) throw new Error();
 const spec = (await response.json()).data as CompositeSpec;
 specs.set(specKey(styleId, designId, colorId, side, revision), spec);
 return spec;
}
const previewImages = (spec: CompositeSpec) => loadImages([spec.blankUrl, spec.artworkUrl].map(url => url && sizedUrl(url, "preview")));
/** Fetches a preview and its card-sized images ahead of time, for a color or design the member is about to pick. */
export function prefetchComposite(styleId: string, designId: string | null, colorId: string, side: string, revision: number) {
 watchChanges();
 const cached = specs.get(specKey(styleId, designId, colorId, side, revision));
 void (cached ? Promise.resolve(cached) : fetchSpec(styleId, designId, colorId, side, revision)).then(previewImages).catch(() => undefined);
}
/**
 * The preview to draw. While a new color, design or side loads, the previous one stays on screen
 * (`loading` is true) so the card never goes blank; the new one appears once its images are ready.
 */
export function useComposite(styleId: string, designId: string | null, colorId: string, side: string, revision: number) {
 watchChanges();
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>subscribePreviewChanges(detail=>{if(affectsPreview(detail,{styleId,designId,colorId,side}))setRefresh(value=>value+1);}),[styleId,designId,colorId,side]);
 const key = specKey(styleId, designId, colorId, side, revision);
 // A preview fetched earlier in this page (a dialog reopening the same view) shows at once.
 const [shown, setShown] = useState<{ key: string; spec: CompositeSpec | null; error: boolean } | null>(() => { const spec = specs.get(key); return spec ? { key, spec, error: false } : null; });
 useEffect(() => {
  let active = true;
  const cached = refresh === 0 ? specs.get(key) : undefined;
  (cached ? Promise.resolve(cached) : fetchSpec(styleId, designId, colorId, side, revision))
   .then(async spec => { await previewImages(spec); if (active) setShown({ key, spec, error: false }); })
   .catch(() => { if (active) setShown({ key, spec: null, error: true }); });
  return () => { active = false; };
 }, [styleId, designId, colorId, side, revision, refresh, key]);
 const current = shown?.key === key;
 return { spec: shown && !shown.error ? shown.spec : null, error: current && !!shown?.error, loading: !current };
}
/** A spinner over a preview that is changing, or in a corner while zoom sharpens. The preview itself is marked busy for assistive technology. */
export function PreviewSpinner({ corner = false, inline = false }: { corner?: boolean; inline?: boolean }) {
 return <span className={`preview-spinner${corner ? " is-corner" : ""}${inline ? " is-inline" : ""}`} aria-hidden="true" data-testid="preview-spinner" />;
}
export function CompositePreview({ styleId, designId, colorId, side, revision, label, size="preview" }: { styleId: string; designId: string | null; colorId: string; side: string; revision: number; label: string; size?: ImageSize }) {
 const { spec, error, loading } = useComposite(styleId, designId, colorId, side, revision);
 const sharpening = useSharpening(spec ? [spec.blankUrl, spec.artworkUrl] : [], size);
 if (!spec) return <div className="preview-loading" aria-busy={!error || undefined}>{error ? "Preview unavailable. Reload to try again." : <><PreviewSpinner inline />Loading preview…</>}</div>;
 return <><Composite spec={spec} label={label} size={size} busy={loading} />{loading ? <PreviewSpinner /> : sharpening && <PreviewSpinner corner />}</>;
}
