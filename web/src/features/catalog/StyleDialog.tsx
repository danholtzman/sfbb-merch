"use client";
import { useEffect, useRef, useState } from "react";
import { Modal } from "../../components/Modal";
import { parseUsd } from "../../domain/money";
import type { MerchTypeView } from "../../domain/types";
import { ColorRows, nextColorName, type ColorDraft } from "./ColorRows";
import { ErrorMessage, type SeasonError } from "../seasons/SeasonDialog";
import { catalogRequest } from "./api";
import { useGallery } from "../artwork/gallery-client";
import { uploadImage } from "../artwork/UploadField";
import { DesignRows, type DesignDraft } from "./DesignRows";
import { ArtworkSwaps, type SwapInput } from "./ArtworkSwaps";
import type { ArtworkSwapView } from "../../domain/types";
import { PhotoSlot } from "./PhotoSlot";
import { SizeRows, nextSizeName, type SizeDraft } from "./SizeRows";
import { lowerLabel } from "../merch-types/options";
import type { CatalogStyle, CatalogSnapshot } from "./service";
import { PlacementEditor, type PlacementTarget, type Scope } from "../artwork/PlacementEditor";
import { SeasonDesignChecklist, useSeasonDesigns } from "./SeasonDesigns";
import { StyleSeasons, type SeasonChoice } from "./StyleSeasons";
import { PersonalizationFields, personalizationDraft, personalizationInput, type PersonalizationDraft } from "./PersonalizationFields";
type Details = { name: string; description: string; manufacturerUrl: string; productCode: string; typeId: string; personalization: PersonalizationDraft };
type SaveState = "idle" | "saving" | "saved" | "error";
const detailsOf = (style: CatalogStyle): Details => ({ name: style.name, description: style.description, manufacturerUrl: style.manufacturerUrl, productCode: style.productCode, typeId: style.typeId, personalization: personalizationDraft(style.personalization) });
const sameDetails = (a: Details, b: Details) => JSON.stringify(a) === JSON.stringify(b);
/** Whether a back photo is needed: only when a design has back artwork to show on it. */
const needsBack = (style: CatalogStyle) => style.designs.some(d => d.backArtworkId);
/** Puts items in the order of the given ids; any other item keeps its place after them. */
function sortByIds<T extends { id?: string }>(items: T[], ids: string[]) {
 const rank = (item: T) => { const i = item.id ? ids.indexOf(item.id) : -1; return i < 0 ? ids.length : i; };
 return [...items].sort((a, b) => rank(a) - rank(b));
}
/**
 * Manage merchandise. Every field saves when it is left (checkboxes and menus as
 * soon as they change), one save at a time, so there are no Save buttons.
 */
export function StyleDialog({ types, style, seasonId, seasons, csrfToken, onClose, onUpdated, onDeleted }: { types: MerchTypeView[]; style: CatalogStyle; seasonId: string; seasons: SeasonChoice[]; csrfToken: string; onClose: () => void; onUpdated: (style: CatalogStyle) => Promise<void>; onDeleted: (id: string) => Promise<void> }) {
 // Saves run in order; each one starts from the newest saved version of the item.
 const latest = useRef(style), queue = useRef<Promise<void>>(Promise.resolve());
 useEffect(() => { if (style.version > latest.current.version) latest.current = style; }, [style]);
 const [details, setDetails] = useState<Details>(() => detailsOf(style));
 // An item without sizes has one price: its only size's own price when it has one.
 const [price, setPrice] = useState(((style.hasSizes ? style.unitPriceCents : style.sizes[0]?.priceCents ?? style.unitPriceCents) / 100).toFixed(2));
 const [sizeEdits, setSizeEdits] = useState<Record<string, { label: string; price: string }>>({});
 const [colorEdits, setColorEdits] = useState<Record<string, { name: string; hex: string }>>({});
 const [state, setState] = useState<SaveState>("idle"), [error, setError] = useState<SeasonError | null>(null);
 const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false);
 const [removingDesign, setRemovingDesign] = useState<DesignDraft | null>(null), [removingColor, setRemovingColor] = useState<ColorDraft | null>(null);
 const gallery = useGallery(csrfToken);
 // The season being viewed: an every-season item has no season of its own. It can offer
 // only all-seasons designs, so a design for one season shows only while it still offers it.
 const seasonDesigns = (useSeasonDesigns(seasonId, csrfToken).snapshot?.designs ?? []).filter(sd => !style.everySeason || sd.allSeasons || style.designs.some(d => d.seasonDesignId === sd.id));
 // Types with and without artwork cannot be swapped, so offer only matching types.
 // A type without sizes or colors fits only an item with one size or color.
 const typeOptions = types.filter(t => t.id === style.typeId || (t.supportsArtwork === style.supportsArtwork && (t.hasSizes || style.sizes.length <= 1) && (t.hasColors || style.colors.length <= 1)));
 // Designs are the season's designs, as a checklist. A design not linked to one (an
 // unnamed placeholder, or one added before every design became a season design) shows below it.
 const linked = style.designs.filter(d => d.seasonDesignId);
 const designRows: DesignDraft[] = style.designs.filter(d => !d.seasonDesignId).map(d => ({ key: d.id, id: d.id, name: d.name, frontArtworkId: d.frontArtworkId, backArtworkId: d.backArtworkId, frontAssetId: d.frontAssetId, backAssetId: d.backAssetId }));
 const priceText = (cents: number | null) => cents === null ? "" : (cents / 100).toFixed(2);
 // A dropped size shows in its new place while the new order saves.
 const [sizeOrder, setSizeOrder] = useState<string[] | null>(null);
 const orderedSizes = sizeOrder ? sortByIds(style.sizes, sizeOrder) : style.sizes;
 const sizeRows: SizeDraft[] = orderedSizes.map(s => ({ id: s.id, key: s.id, label: sizeEdits[s.id]?.label ?? s.label, price: sizeEdits[s.id]?.price ?? priceText(s.priceCents ?? null) }));
 const colorRows: ColorDraft[] = style.colors.map(c => ({ id: c.id, key: c.id, name: colorEdits[c.id]?.name ?? c.name, hex: colorEdits[c.id]?.hex ?? c.hex }));

 /** Queues one save. The work gets the newest item and returns its new state, or null when nothing changed. */
 function save(work: (current: CatalogStyle) => Promise<CatalogStyle | null>): Promise<void> {
  const next = queue.current.then(async () => {
   setState("saving"); setError(null);
   try { const updated = await work(latest.current); if (updated) { latest.current = updated; await onUpdated(updated); } setState("saved"); }
   catch (e) { setState("error"); setError(e as SeasonError); }
  });
  queue.current = next; return next;
 }
 const request = (url: string, method: string, body: unknown) => catalogRequest<CatalogStyle>(csrfToken, url, method, body);
 function saveDetails(draft: Details = details) {
  // A blank name isn't saved: the field goes back to the saved name.
  const name = draft.name.trim() || latest.current.name;
  if (name !== draft.name) { draft = { ...draft, name }; setDetails(draft); }
  return save(async current => sameDetails(draft, detailsOf(current)) ? null : request(`/api/admin/styles/${current.id}`, "PATCH", { expectedVersion: current.version, name: draft.name, description: draft.description, manufacturerUrl: draft.manufacturerUrl, productCode: draft.productCode, typeId: draft.typeId, ...personalizationInput(draft.personalization) }));
 }
 function changeDetails(patch: Partial<Details>, now = false) { const draft = { ...details, ...patch }; setDetails(draft); if (now) void saveDetails(draft); }
 function savePrice() {
  return save(async current => {
   const cents = parseUsd(price);
   // Without sizes the price is the default price, so clear any own price the one size kept.
   const own = current.hasSizes ? undefined : current.sizes[0];
   let updated: CatalogStyle | null = null;
   if (own && own.priceCents != null) updated = await request(`/api/admin/styles/${current.id}/sizes`, "PATCH", { expectedVersion: current.version, sizes: [{ id: own.id, label: own.label, priceCents: null }] });
   const base = updated ?? current;
   if (cents === base.unitPriceCents) return updated;
   updated = await request(`/api/admin/styles/${base.id}/price`, "PATCH", { expectedVersion: base.version, unitPriceCents: cents }); setPrice((updated.unitPriceCents / 100).toFixed(2)); return updated;
  });
 }
 type SizeSave = { id?: string; label: string; priceCents: number | null };
 /** Saves the whole size list from the newest item, with this dialog's edits applied. */
 function saveSizes(change: (sizes: SizeSave[]) => SizeSave[] = s => s) {
  const edits = sizeEdits;
  return save(async current => {
   const base = current.sizes.map(s => { const edit = edits[s.id]; return { id: s.id, label: (edit?.label ?? s.label).trim(), priceCents: edit ? (edit.price.trim() === "" ? null : parseUsd(edit.price.trim())) : s.priceCents ?? null }; });
   const sizes = change(base);
   if (JSON.stringify(sizes) === JSON.stringify(current.sizes.map(s => ({ id: s.id, label: s.label, priceCents: s.priceCents ?? null })))) { setSizeEdits({}); return null; }
   const updated = await request(`/api/admin/styles/${current.id}/sizes`, "PATCH", { expectedVersion: current.version, sizes: sizes.map(({ id, label, priceCents }) => ({ ...(id ? { id } : {}), label, priceCents })) });
   setSizeEdits({}); return updated;
  });
 }
 function commitSize(row: SizeDraft) { if (!row.label.trim()) return; void saveSizes(); }
 /** Saves sizes in the dropped order. A size added meanwhile keeps its place at the end. */
 function reorderSizes(order: SizeDraft[]) {
  const ids = order.flatMap(r => r.id ? [r.id] : []);
  setSizeOrder(ids);
  void saveSizes(sizes => sortByIds(sizes, ids)).finally(() => setSizeOrder(null));
 }
 /** Saves the whole color list from the newest item, with this dialog's edits applied. */
 function saveColors(change: (colors: Array<{ id?: string; name: string; hex: string }>) => Array<{ id?: string; name: string; hex: string }> = c => c) {
  return save(async current => {
   const base = current.colors.map(c => ({ id: c.id, name: colorEdits[c.id]?.name ?? c.name, hex: colorEdits[c.id]?.hex ?? c.hex }));
   const colors = change(base);
   if (JSON.stringify(colors) === JSON.stringify(current.colors.map(c => ({ id: c.id, name: c.name, hex: c.hex })))) return null;
   const updated = await request(`/api/admin/styles/${current.id}/colors`, "PATCH", { expectedVersion: current.version, colors: colors.map(({ id, name, hex }) => ({ ...(id ? { id } : {}), name: name.trim(), hex })) });
   setColorEdits({}); return updated;
  });
 }
 function commitColor(row: ColorDraft) { if (!row.name.trim()) return; void saveColors(); }
 function uploadPhoto(colorId: string, side: "front" | "back", file: File) {
  return save(current => uploadImage<CatalogStyle>(csrfToken, `/api/admin/styles/${current.id}/blank-photos/${side}`, file, current.version, colorId));
 }
 function removePhoto(colorId: string, side: "front" | "back") {
  return save(current => request(`/api/admin/styles/${current.id}/blank-photos/${side}`, "DELETE", { expectedVersion: current.version, colorId }));
 }
 function saveDesign(row: DesignDraft, patch: Partial<DesignDraft>) {
  return save(async current => {
   const design = current.designs.find(d => d.id === row.id); if (!design) return null;
   const next = { name: design.name, frontArtworkId: design.frontArtworkId, backArtworkId: design.backArtworkId, ...patch };
   return request(`/api/admin/designs/${design.id}`, "PATCH", { expectedVersion: design.version, name: next.name, frontArtworkId: next.frontArtworkId, backArtworkId: next.backArtworkId });
  });
 }
 async function removeDesign(row: DesignDraft) {
  await save(async current => { const design = current.designs.find(d => d.id === row.id); return design ? request(`/api/admin/designs/${design.id}`, "DELETE", { expectedVersion: design.version }) : null; });
  setRemovingDesign(null);
 }
 function offerSeasonDesign(seasonDesignId: string, offered: boolean) {
  return save(current => request(`/api/admin/styles/${current.id}/season-designs`, "POST", { seasonDesignId, offered }));
 }
 function setEverySeason(everySeason: boolean) {
  return save(current => request(`/api/admin/styles/${current.id}/seasons`, "PATCH", { expectedVersion: current.version, seasonId, everySeason }));
 }
 function setSeasonOffered(target: string, offered: boolean) {
  return save(current => request(`/api/admin/styles/${current.id}/seasons`, "PATCH", { expectedVersion: current.version, seasonId: target, offered }));
 }
 function saveSwaps(colorId: string, swaps: SwapInput[]) {
  return save(current => request(`/api/admin/styles/${current.id}/artwork-swaps`, "PUT", { expectedVersion: current.version, colorId, swaps }));
 }
 // A swap's placement opens on the first design showing its artwork, on the side it shows.
 const [placing, setPlacing] = useState<{ target: PlacementTarget; scope: Scope } | null>(null);
 function placeSwap(swap: ArtworkSwapView) {
  const design = style.designs.find(d => d.frontArtworkId === swap.fromArtworkId) ?? style.designs.find(d => d.backArtworkId === swap.fromArtworkId);
  if (design) setPlacing({ target: { styleId: style.id, designId: design.id, colorId: swap.colorId, side: design.frontArtworkId === swap.fromArtworkId ? "front" : "back" }, scope: "swap" });
 }
 // A color's own placement opens on the first design with artwork, front first.
 function placeColor(colorId: string) {
  const design = style.designs.find(d => d.frontArtworkId) ?? style.designs.find(d => d.backArtworkId);
  if (design) setPlacing({ target: { styleId: style.id, designId: design.id, colorId, side: design.frontArtworkId ? "front" : "back" }, scope: "colorWide" });
 }
 /** Reloads the item after a placement save, which doesn't change the item itself. */
 function placementSaved() {
  setPlacing(null);
  return save(async current => (await catalogRequest<CatalogSnapshot>(csrfToken, `/api/admin/seasons/${seasonId}/catalog`)).styles.find(s => s.id === current.id) ?? null);
 }
 async function removeColor(row: ColorDraft) { await saveColors(colors => colors.filter(c => c.id !== row.id)); setRemovingColor(null); }
 /** Finishes pending saves before closing, so nothing typed is lost. */
 async function close() { setBusy(true); await queue.current; setBusy(false); onClose(); }
 const photoUrl = (colorId: string, side: "front" | "back") => { const photo = style.photos.find(p => p.side === side && p.colorId === colorId) ?? style.photos.find(p => p.side === side && p.colorId === null); return photo ? `/api/assets/${photo.assetId}` : null; };
 const word = lowerLabel(style.sizeLabel);
 const photoSlots = (row: ColorDraft) => <div className="color-photos">{(["front", "back"] as const).map(side => <PhotoSlot key={side} colorName={style.hasColors ? row.name : style.name} side={side} url={photoUrl(row.id!, side)} required={side === "front" || needsBack(style)} onFile={file => uploadPhoto(row.id!, side, file)} onRemove={() => removePhoto(row.id!, side)} />)}</div>;
 const status = state === "saving" ? "Saving…" : state === "saved" ? "All changes saved" : "";

 return <Modal title={confirm ? `Delete ${style.name}?` : `Manage ${style.name}`} onClose={() => void close()} busy={busy}>
  {confirm ? <><p>Delete “{style.name}” and its product photos, placements, and unsent bag items? Its designs’ artwork stays in the gallery. Merchandise used by any order, including cancelled orders, cannot be deleted.</p><ErrorMessage error={error} /><div className="dialog-actions"><button className="danger" disabled={busy} onClick={async () => { setBusy(true); setError(null); try { await catalogRequest(csrfToken, `/api/admin/styles/${style.id}`, "DELETE", { expectedVersion: latest.current.version }); await onDeleted(style.id); } catch (e) { setError(e as SeasonError); } finally { setBusy(false); } }}>Yes, delete merchandise</button><button className="secondary" disabled={busy} onClick={() => { setConfirm(false); setError(null); }}>Keep merchandise</button></div></> : <>
   <div className="manage-fields">
   <p role="status" className={`save-state ${state}`}>{status}</p>
   <label>Name<input required maxLength={60} value={details.name} onChange={e => changeDetails({ name: e.target.value })} onBlur={() => void saveDetails()} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
   <div className="form-row"><label>Merchandise type<select value={details.typeId} onChange={e => changeDetails({ typeId: e.target.value }, true)}>{typeOptions.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label></div>
   <label>Description<input maxLength={160} value={details.description} onChange={e => changeDetails({ description: e.target.value })} onBlur={() => void saveDetails()} /></label>
   <label>Manufacturer URL (optional)<input type="url" maxLength={2048} placeholder="https://" value={details.manufacturerUrl} onChange={e => changeDetails({ manufacturerUrl: e.target.value })} onBlur={() => void saveDetails()} /></label>
   <label>Product code (optional)<input maxLength={60} placeholder="SKU or style number" value={details.productCode} onChange={e => changeDetails({ productCode: e.target.value })} onBlur={() => void saveDetails()} /></label>
   <div onBlur={() => void saveDetails()}>
    <PersonalizationFields draft={details.personalization} onChange={next => changeDetails({ personalization: next }, next.personalizable !== details.personalization.personalizable || next.personalizationRequired !== details.personalization.personalizationRequired)} />
   </div>
   <p className="field-help">Changes save as soon as you leave a field.</p>

   {/* Items of a type without sizes have one price and no size rows. */}
   {style.hasSizes ? <section className="form-section"><h3>{style.sizeLabel} and prices</h3>
    <p className="field-help">Add, rename or remove {word} options for this item. Every {word} uses the default price unless you give it its own. Existing orders keep the price they were placed at.</p>
    <label className="default-price">Default price<div className="money-input"><span aria-hidden="true">$</span><input aria-label="Default price" type="number" min="0" step="0.01" value={price} onChange={e => setPrice(e.target.value)} onBlur={() => void savePrice()} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} /></div></label>
    <SizeRows rows={sizeRows} label={style.sizeLabel} defaultPrice={price} orderedSizeIds={style.orderedSizeIds}
     onEdit={(row, patch) => setSizeEdits(edits => ({ ...edits, [row.key]: { label: patch.label ?? row.label, price: patch.price ?? row.price } }))}
     onCommit={commitSize}
     onUseDefault={row => { setSizeEdits(edits => { const next = { ...edits }; delete next[row.key]; return next; }); void saveSizes(sizes => sizes.map(s => s.id === row.id ? { ...s, priceCents: null } : s)); }}
     onRemove={row => void saveSizes(sizes => sizes.filter(s => s.id !== row.id))}
     onReorder={reorderSizes}
     onAdd={() => void saveSizes(sizes => [...sizes, { label: nextSizeName(sizes, style.sizeLabel), priceCents: null }])} />
   </section>
    : <section className="form-section"><h3>Price</h3>
    <div className="default-price"><div className="money-input"><span aria-hidden="true">$</span><input aria-label="Price" type="number" min="0" step="0.01" value={price} onChange={e => setPrice(e.target.value)} onBlur={() => void savePrice()} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} /></div></div>
    <p className="field-help">{style.typeName} items have one size, so there’s one price. Existing orders keep the price they were placed at.</p>
   </section>}

   {/* Items of a type without colors have one set of product photos. */}
   {style.hasColors ? <section className="form-section"><h3>Colors and product photos</h3>
    <p className="field-help">Upload an unprinted photo of each color. Front photos are needed before the season is published{needsBack(style) ? "; back photos are needed because a design has back artwork" : "; back photos are optional"}.</p>
    {removingColor ? <div className="inline-confirm"><h4>Remove {removingColor.name}?</h4><p>Its product photos and color-specific placements are deleted too.</p><div className="dialog-actions"><button type="button" className="danger" onClick={() => void removeColor(removingColor)}>Yes, remove color</button><button type="button" className="secondary" onClick={() => setRemovingColor(null)}>Keep color</button></div></div>
     : <ColorRows rows={colorRows} orderedColorIds={style.orderedColorIds}
       onEdit={(row, patch) => setColorEdits(edits => ({ ...edits, [row.key]: { name: patch.name ?? row.name, hex: patch.hex ?? row.hex } }))}
       onCommit={commitColor} onRemove={row => setRemovingColor(row)}
       onAdd={() => void saveColors(colors => [...colors, { name: nextColorName(colors), hex: "#1349DF" }])}
       photos={photoSlots}
       extra={style.supportsArtwork && style.colors.length > 1 ? row => row.id && <ArtworkSwaps style={style} color={{ id: row.id, name: style.colors.find(c => c.id === row.id)?.name ?? row.name, hex: row.hex }} gallery={gallery.items} disabled={busy} onSave={saveSwaps} onPlace={placeSwap} onPlaceColor={placeColor} onUpload={file => gallery.upload(file)} /> : undefined} />}
   </section>
    : <section className="form-section"><h3>Product photos</h3>
    <p className="field-help">A front photo is needed before the season is published{needsBack(style) ? "; a back photo is needed because a design has back artwork" : "; a back photo is optional"}.</p>
    {style.colors[0] && <div className="single-photos">{photoSlots(colorRows[0])}</div>}
   </section>}

   {style.supportsArtwork && (removingDesign ? <section className="form-section inline-confirm"><h3>Remove {removingDesign.name}?</h3><p>Members will no longer be able to choose “{removingDesign.name}”, and its saved placements are deleted. Its artwork stays in the gallery.</p><div className="dialog-actions"><button type="button" className="danger" onClick={() => void removeDesign(removingDesign)}>Yes, remove design</button><button type="button" className="secondary" onClick={() => setRemovingDesign(null)}>Keep design</button></div></section>
    : <section className="form-section"><h3>Designs</h3>
      <p className="field-help">Check the designs {style.name} offers.{style.everySeason ? " Because it’s offered every season, it can offer only all-seasons designs." : ""} Members choose a design when there is more than one. Add or change designs under Merchandise › Designs.</p>
      {!!seasonDesigns.length && <SeasonDesignChecklist expanded designs={seasonDesigns} checked={seasonDesigns.filter(sd => linked.some(d => d.seasonDesignId === sd.id)).map(sd => sd.id)}
       locked={linked.filter(d => style.orderedDesignIds.includes(d.id)).map(d => ({ id: d.seasonDesignId!, reason: "Used by an order" }))}
       lastId={style.designs.length === 1 ? linked[0]?.seasonDesignId ?? undefined : undefined} keepOne={!designRows.length} onToggle={(id, on) => void offerSeasonDesign(id, on)} />}
      {!!designRows.length && <DesignRows rows={designRows} gallery={gallery.items} lockedIds={style.orderedDesignIds} itemName={style.name} seasonId={seasonId} title="Not in the season’s designs" otherCount={linked.length} onUpload={file => gallery.upload(file)} onRemove={row => setRemovingDesign(row)}
       onRename={(row, name) => saveDesign(row, { name })} onChange={(row, patch) => saveDesign(row, patch)} />}
      {!seasonDesigns.length && !designRows.length && <p className="field-help">This season has no designs yet. Add them under Merchandise › Designs.</p>}
     </section>)}

   <StyleSeasons style={style} seasonId={seasonId} seasons={seasons} onEverySeason={setEverySeason} onOffered={setSeasonOffered} />

   <ErrorMessage error={error} />
   </div>
   <div className="dialog-actions"><button className="primary" disabled={busy} onClick={() => void close()}>Done</button><button className="danger delete-season" disabled={busy} onClick={async () => { await queue.current; setConfirm(true); setError(null); }}>Delete merchandise</button></div>
  </>}
 {placing && <PlacementEditor style={style} initial={placing.target} scope={placing.scope} csrfToken={csrfToken} onClose={() => setPlacing(null)} onSaved={() => void placementSaved()} />}
 </Modal>;
}
