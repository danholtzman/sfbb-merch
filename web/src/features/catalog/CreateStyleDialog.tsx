"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Modal } from "../../components/Modal";
import { parseUsd } from "../../domain/money";
import { ColorRows, nextColorName, type ColorDraft } from "./ColorRows";
import { ErrorMessage, type SeasonError } from "../seasons/SeasonDialog";
import { catalogRequest } from "./api";
import type { CatalogStyle } from "./service";
import type { MerchTypeView } from "../../domain/types";
import { artworkSummary } from "../merch-types/MerchTypesDialog";
import { DEFAULT_SIZES, HIDDEN_COLOR, HIDDEN_SIZE_LABEL, lowerLabel } from "../merch-types/options";
import { PhotoSlot } from "./PhotoSlot";
type DraftPhoto = { file: File; url: string };
type DraftPhotos = Record<string, Partial<Record<"front" | "back", DraftPhoto>>>;
import { uploadImage } from "../artwork/UploadField";
import { useGallery } from "../artwork/gallery-client";
import { DesignRows, nextDesignName, type DesignDraft } from "./DesignRows";
import { SizeRows, nextSizeName, type SizeDraft } from "./SizeRows";
import { DEFAULT_DESIGN_NAME } from "../artwork/designs";
import { createStyleSchema, parseCatalog, validateColorNames, validateSizeLabels } from "./colors";
import { SeasonDesignChecklist, useSeasonDesigns } from "./SeasonDesigns";
import { PersonalizationFields, blankPersonalization, personalizationDraft, personalizationInput, type PersonalizationDraft } from "./PersonalizationFields";
const defaults = { name: "", description: "", manufacturerUrl: "", productCode: "", price: "25" };
// A type without sizes or colors gives each item one hidden size or color.
const defaultSizes = (type: MerchTypeView | null): SizeDraft[] => (type && !type.hasSizes ? [HIDDEN_SIZE_LABEL] : type?.defaultSizes.length ? type.defaultSizes : DEFAULT_SIZES).map(label => ({ key: label, label, price: "" }));
const defaultColors = (type: MerchTypeView | null): ColorDraft[] => [{ key: "initial", ...(type && !type.hasColors ? HIDDEN_COLOR : { name: "Band blue", hex: "#1349DF" }) }];
const defaultDesigns = (): DesignDraft[] => [{ key: "initial", name: DEFAULT_DESIGN_NAME, frontArtworkId: null, backArtworkId: null }];
/** Adding merchandise starts with its type; the type decides whether artwork applies. */
export function CreateStyleDialog({ types, styles, seasonId, csrfToken, onClose, onCreated }: { types: MerchTypeView[]; styles: CatalogStyle[]; seasonId: string; csrfToken: string; onClose: () => void; onCreated: (style: CatalogStyle) => Promise<void> }) {
 const [type, setType] = useState<MerchTypeView | null>(null), [choice, setChoice] = useState(types[0]?.id ?? "");
 const [values, setValues] = useState(defaults), [template, setTemplate] = useState("");
 const [personalization, setPersonalization] = useState<PersonalizationDraft>(blankPersonalization);
 const [colors, setColors] = useState<ColorDraft[]>(() => defaultColors(null)), [sizes, setSizes] = useState<SizeDraft[]>(() => defaultSizes(null));
 const [designs, setDesigns] = useState<DesignDraft[]>(defaultDesigns), [photos, setPhotos] = useState<DraftPhotos>({});
 const gallery = useGallery(csrfToken);
 // With season designs, new merchandise offers all of them unless the admin unchecks some.
 const seasonDesigns = useSeasonDesigns(seasonId, csrfToken).snapshot?.designs ?? [];
 const [unchecked, setUnchecked] = useState<string[]>([]), [ownDesigns, setOwnDesigns] = useState(false);
 const urls = useRef(new Set<string>()), stored = useRef(new Map<File, string>());
 useEffect(() => { const tracked = urls.current; return () => { for (const url of tracked) URL.revokeObjectURL(url); }; }, []);
 const [busy, setBusy] = useState(false), [error, setError] = useState<SeasonError | null>(null);
 const sameType = type ? styles.filter(s => s.typeId === type.id) : [];
 function changePhoto(key: string, side: "front" | "back", file: File | null) {
  const previous = photos[key]?.[side]; if (previous) { URL.revokeObjectURL(previous.url); urls.current.delete(previous.url); }
  const photo = file ? { file, url: URL.createObjectURL(file) } : undefined; if (photo) urls.current.add(photo.url);
  setPhotos(current => ({ ...current, [key]: { ...current[key], [side]: photo } }));
 }
 function start(next: MerchTypeView) {
  // A new type starts from a clean form so no artwork or copy carries over.
  setType(next); setTemplate(""); setUnchecked([]); setOwnDesigns(false); setValues(defaults); setColors(defaultColors(next)); setSizes(defaultSizes(next)); setPersonalization(blankPersonalization); setDesigns(defaultDesigns()); setPhotos({}); setError(null);
 }
 function copyFrom(id: string) {
  setTemplate(id); setPhotos({});
  const style = styles.find(s => s.id === id);
  if (!style) { setValues(defaults); setColors(defaultColors(type)); setSizes(defaultSizes(type)); setPersonalization(blankPersonalization); setDesigns(defaultDesigns()); return; }
  setValues({ name: style.name, description: style.description, manufacturerUrl: style.manufacturerUrl, productCode: style.productCode, price: (style.unitPriceCents / 100).toFixed(2) });
  setSizes(style.sizes.map(s => ({ key: s.id, label: s.label, price: s.priceCents == null ? "" : (s.priceCents / 100).toFixed(2) })));
  setColors(style.colors.map(c => ({ key: c.id, name: c.name, hex: c.hex }))); setPersonalization(personalizationDraft(style.personalization));
  // A template offers the same season designs, and its own designs are copied.
  setUnchecked(seasonDesigns.filter(sd => !style.designs.some(d => d.seasonDesignId === sd.id)).map(sd => sd.id));
  const own = style.designs.filter(d => !d.seasonDesignId); setOwnDesigns(!!own.length && style.designs.length > own.length);
  if (style.designs.length > own.length) { setDesigns(own.map(d => ({ key: d.id, name: d.name, frontArtworkId: d.frontArtworkId, backArtworkId: d.backArtworkId, frontAssetId: d.frontAssetId, backAssetId: d.backAssetId }))); return; }
  setDesigns(style.designs.length ? style.designs.map(d => ({ key: d.id, name: d.name, frontArtworkId: d.frontArtworkId, backArtworkId: d.backArtworkId, frontAssetId: d.frontAssetId, backAssetId: d.backAssetId })) : defaultDesigns());
 }
 async function submit(event: FormEvent) {
  event.preventDefault(); if (!type) return; setBusy(true); setError(null);
  const own = ownDesigns ? designs : [];
  try {
   const input = { name: values.name, description: values.description, manufacturerUrl: values.manufacturerUrl, productCode: values.productCode, unitPriceCents: parseUsd(values.price), typeId: type.id, ...personalizationInput(personalization), colors: colors.map(({ name, hex }) => ({ name, hex })), sizes: sizes.map(s => ({ label: s.label.trim(), priceCents: !type.hasSizes || s.price.trim() === "" ? null : parseUsd(s.price.trim()) })), designs: type.supportsArtwork ? (useSeason ? own : designs).map(({ name, frontArtworkId, backArtworkId }) => ({ name, frontArtworkId, backArtworkId })) : [], ...(useSeason ? { seasonDesignIds: chosenSeason } : {}), ...(styles.some(s => s.id === template) ? { templateStyleId: template } : {}) };
   parseCatalog(createStyleSchema, input); validateColorNames(input.colors); validateSizeLabels(input.sizes);
   const blankPhotos: Array<{ colorPosition: number; side: "front" | "back"; assetId: string }> = [];
   for (const [colorPosition, color] of colors.entries()) for (const side of ["front", "back"] as const) {
    const photo = photos[color.key]?.[side]; if (!photo) continue;
    let assetId = stored.current.get(photo.file);
    if (!assetId) { assetId = (await uploadImage<{ id: string }>(csrfToken, "/api/admin/blank-photos", photo.file)).id; stored.current.set(photo.file, assetId); }
    blankPhotos.push({ colorPosition, side, assetId });
   }
   const style = await catalogRequest<CatalogStyle>(csrfToken, `/api/admin/seasons/${seasonId}/catalog`, "POST", { ...input, blankPhotos });
   await onCreated(style);
  } catch (e) { setError(e as SeasonError); } finally { setBusy(false); }
 }
 if (!type) return <Modal title="Add merchandise" onClose={onClose} busy={busy}><form onSubmit={e => { e.preventDefault(); const next = types.find(t => t.id === choice); if (next) start(next); }}>
  <fieldset className="type-choices"><legend>What kind of merchandise?</legend>
   {types.map(t => <label className="type-choice" key={t.id}><input type="radio" name="merch-type" value={t.id} checked={choice === t.id} onChange={() => setChoice(t.id)} /><span><strong>{t.name}</strong><small>{artworkSummary(t)}</small></span></label>)}
  </fieldset>
  <p className="field-help">Add or change types, and whether they have artwork, sizes and colors, under Merchandise types.</p>
  <div className="dialog-actions"><button className="primary" type="submit" disabled={!choice}>Continue</button><button className="secondary" type="button" onClick={onClose}>Cancel</button></div>
 </form></Modal>;
 const word = lowerLabel(type.sizeLabel);
 const useSeason = type.supportsArtwork && !!seasonDesigns.length, chosenSeason = seasonDesigns.filter(d => !unchecked.includes(d.id)).map(d => d.id);
 const designRows = <DesignRows rows={designs} gallery={gallery.items} itemName={values.name} seasonId={seasonId} onUpload={file => gallery.upload(file)} title={useSeason ? "Designs just for this item" : undefined} otherCount={useSeason ? chosenSeason.length : 0}
   onChange={(row, patch) => setDesigns(current => current.map(d => d.key === row.key ? { ...d, ...patch } : d))}
   onAdd={() => setDesigns(current => [...current, { key: crypto.randomUUID(), name: nextDesignName(current), frontArtworkId: null, backArtworkId: null }])}
   onRemove={row => setDesigns(current => { const next = current.filter(d => d.key !== row.key); if (useSeason && !next.length) setOwnDesigns(false); return next; })} />;
 const photoSlots = (row: ColorDraft) => <div className="color-photos">{(["front", "back"] as const).map(side => <PhotoSlot key={side} colorName={type.hasColors ? row.name : values.name} side={side} url={photos[row.key]?.[side]?.url ?? null} required={side === "front" || (type.supportsArtwork && (designs.some(d => d.backArtworkId) || seasonDesigns.some(d => d.backArtworkId && !unchecked.includes(d.id))))} onFile={file => changePhoto(row.key, side, file)} onRemove={() => changePhoto(row.key, side, null)} />)}</div>;
 return <Modal title={`Add ${type.name}`} onClose={onClose} busy={busy}><form onSubmit={submit}><fieldset disabled={busy}>
  <p className="chosen-type"><span>Type: <strong>{type.name}</strong> · {artworkSummary(type)}</span><button type="button" className="text-button" onClick={() => setType(null)}>Change type</button></p>
  {!!sameType.length && <label>Start from<select value={template} onChange={e => copyFrom(e.target.value)}><option value="">Blank form</option><optgroup label={`${type.name} merchandise in this season`}>{sameType.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup></select></label>}
  <label>Merchandise name<input autoFocus required maxLength={60} value={values.name} onChange={e => setValues({ ...values, name: e.target.value })} /></label>
  <label>Description<input maxLength={160} value={values.description} onChange={e => setValues({ ...values, description: e.target.value })} /></label>
  <label>Manufacturer URL (optional)<input type="url" maxLength={2048} placeholder="https://" value={values.manufacturerUrl} onChange={e => setValues({ ...values, manufacturerUrl: e.target.value })} /></label>
  <label>Product code (optional)<input maxLength={60} placeholder="SKU or style number" value={values.productCode} onChange={e => setValues({ ...values, productCode: e.target.value })} /></label>
  <PersonalizationFields draft={personalization} onChange={setPersonalization} />
  {useSeason ? <section className="form-section"><h3>Designs</h3>
   <SeasonDesignChecklist designs={seasonDesigns} checked={chosenSeason} onToggle={(id, on) => setUnchecked(current => on ? current.filter(x => x !== id) : [...current, id])} />
   {ownDesigns ? designRows : <button type="button" className="text-button add-design" onClick={() => { setOwnDesigns(true); setDesigns([{ key: crypto.randomUUID(), name: "Design just for this item", frontArtworkId: null, backArtworkId: null }]); }}>+ Design just for this item</button>}
  </section> : type.supportsArtwork && designRows}
  {/* Items without colors have one set of product photos. */}
  {type.hasColors ? <section className="form-section"><h3>Colors and product photos</h3>
   <ColorRows rows={colors} onEdit={(row, patch) => setColors(current => current.map(c => c.key === row.key ? { ...c, ...patch } : c))}
    onAdd={() => setColors(current => [...current, { key: crypto.randomUUID(), name: nextColorName(current), hex: "#1349DF" }])}
    onRemove={row => { for (const side of ["front", "back"] as const) changePhoto(row.key, side, null); setColors(current => current.filter(c => c.key !== row.key)); }}
    photos={photoSlots} />
   <p className="field-help">Product photos can also be added later in Manage merchandise. Front photos are needed before the season is published.</p>
  </section>
   : <section className="form-section"><h3>Product photos</h3>
   <div className="single-photos">{photoSlots(colors[0])}</div>
   <p className="field-help">Product photos can also be added later in Manage merchandise. A front photo is needed before the season is published.</p>
  </section>}
  {type.hasSizes ? <section className="form-section"><h3>{type.sizeLabel} and prices</h3>
   <p className="field-help">Every {word} uses the default price unless you give it its own.</p>
   <label className="default-price">Default price<div className="money-input"><span aria-hidden="true">$</span><input aria-label="Default price" type="number" min="0" step="0.01" required value={values.price} onChange={e => setValues({ ...values, price: e.target.value })} /></div></label>
   <SizeRows rows={sizes} label={type.sizeLabel} defaultPrice={values.price}
    onEdit={(row, patch) => setSizes(current => current.map(s => s.key === row.key ? { ...s, ...patch } : s))}
    onUseDefault={row => setSizes(current => current.map(s => s.key === row.key ? { ...s, price: "" } : s))}
    onAdd={() => setSizes(current => [...current, { key: crypto.randomUUID(), label: nextSizeName(current, type.sizeLabel), price: "" }])}
    onRemove={row => setSizes(current => current.filter(s => s.key !== row.key))}
    onReorder={order => setSizes(order)} />
  </section>
   : <section className="form-section"><h3>Price</h3>
   <div className="default-price"><div className="money-input"><span aria-hidden="true">$</span><input aria-label="Price" type="number" min="0" step="0.01" required value={values.price} onChange={e => setValues({ ...values, price: e.target.value })} /></div></div>
   <p className="field-help">{type.name} items have one size, so there’s one price.</p>
  </section>}
 </fieldset><ErrorMessage error={error} /><div className="dialog-actions"><button className="primary" disabled={busy} type="submit">{busy ? "Adding…" : "Add merchandise"}</button><button className="secondary" type="button" disabled={busy} onClick={() => setType(null)}>Back</button></div>
 </form></Modal>;
}
