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
import { PhotoSlot } from "./PhotoSlot";
type DraftPhoto = { file: File; url: string };
type DraftPhotos = Record<string, Partial<Record<"front" | "back", DraftPhoto>>>;
import { uploadImage } from "../artwork/UploadField";
import { useGallery } from "../artwork/gallery-client";
import { DesignRows, nextDesignName, type DesignDraft } from "./DesignRows";
import { DEFAULT_DESIGN_NAME } from "../artwork/designs";
import { createStyleSchema, parseCatalog, validateColorNames } from "./colors";
import { PersonalizationFields, blankPersonalization, personalizationDraft, personalizationInput, type PersonalizationDraft } from "./PersonalizationFields";
const defaults = { name: "", description: "", manufacturerUrl: "", price: "25", sizes: "XS, S, M, L, XL, 2XL, 3XL" };
const defaultColors = (): ColorDraft[] => [{ key: "initial", name: "Band blue", hex: "#1349DF" }];
const defaultDesigns = (): DesignDraft[] => [{ key: "initial", name: DEFAULT_DESIGN_NAME, frontArtworkId: null, backArtworkId: null }];
/** Adding merchandise starts with its type; the type decides whether artwork applies. */
export function CreateStyleDialog({ types, styles, seasonId, csrfToken, onClose, onCreated }: { types: MerchTypeView[]; styles: CatalogStyle[]; seasonId: string; csrfToken: string; onClose: () => void; onCreated: (style: CatalogStyle) => Promise<void> }) {
 const [type, setType] = useState<MerchTypeView | null>(null), [choice, setChoice] = useState(types[0]?.id ?? "");
 const [values, setValues] = useState(defaults), [template, setTemplate] = useState("");
 const [personalization, setPersonalization] = useState<PersonalizationDraft>(blankPersonalization);
 const [colors, setColors] = useState<ColorDraft[]>(defaultColors);
 const [designs, setDesigns] = useState<DesignDraft[]>(defaultDesigns), [photos, setPhotos] = useState<DraftPhotos>({});
 const gallery = useGallery(csrfToken);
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
  setType(next); setTemplate(""); setValues(defaults); setColors(defaultColors()); setPersonalization(blankPersonalization); setDesigns(defaultDesigns()); setPhotos({}); setError(null);
 }
 function copyFrom(id: string) {
  setTemplate(id); setPhotos({});
  const style = styles.find(s => s.id === id);
  if (!style) { setValues(defaults); setColors(defaultColors()); setPersonalization(blankPersonalization); setDesigns(defaultDesigns()); return; }
  setValues({ name: style.name, description: style.description, manufacturerUrl: style.manufacturerUrl, price: (style.unitPriceCents / 100).toFixed(2), sizes: style.sizes.map(s => s.label).join(", ") });
  setColors(style.colors.map(c => ({ key: c.id, name: c.name, hex: c.hex }))); setPersonalization(personalizationDraft(style.personalization));
  setDesigns(style.designs.length ? style.designs.map(d => ({ key: d.id, name: d.name, frontArtworkId: d.frontArtworkId, backArtworkId: d.backArtworkId, frontAssetId: d.frontAssetId, backAssetId: d.backAssetId })) : defaultDesigns());
 }
 async function submit(event: FormEvent) {
  event.preventDefault(); if (!type) return; setBusy(true); setError(null);
  try {
   const input = { name: values.name, description: values.description, manufacturerUrl: values.manufacturerUrl, unitPriceCents: parseUsd(values.price), typeId: type.id, ...personalizationInput(personalization), colors: colors.map(({ name, hex }) => ({ name, hex })), sizes: values.sizes.split(",").map(s => s.trim()).filter(Boolean), designs: type.supportsArtwork ? designs.map(({ name, frontArtworkId, backArtworkId }) => ({ name, frontArtworkId, backArtworkId })) : [], ...(styles.some(s => s.id === template) ? { templateStyleId: template } : {}) };
   parseCatalog(createStyleSchema, input); validateColorNames(input.colors);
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
  <p className="field-help">Add or change types, and whether they support artwork, under Merchandise types.</p>
  <div className="dialog-actions"><button className="primary" type="submit" disabled={!choice}>Continue</button><button className="secondary" type="button" onClick={onClose}>Cancel</button></div>
 </form></Modal>;
 return <Modal title={`Add ${type.name}`} onClose={onClose} busy={busy}><form onSubmit={submit}><fieldset disabled={busy}>
  <p className="chosen-type"><span>Type: <strong>{type.name}</strong> · {artworkSummary(type)}</span><button type="button" className="text-button" onClick={() => setType(null)}>Change type</button></p>
  {!!sameType.length && <label>Start from<select value={template} onChange={e => copyFrom(e.target.value)}><option value="">Blank form</option><optgroup label={`${type.name} merchandise in this season`}>{sameType.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup></select></label>}
  <label>Merchandise name<input autoFocus required maxLength={60} value={values.name} onChange={e => setValues({ ...values, name: e.target.value })} /></label>
  <label>Description<input maxLength={160} value={values.description} onChange={e => setValues({ ...values, description: e.target.value })} /></label>
  <label>Manufacturer URL (optional)<input type="url" maxLength={2048} placeholder="https://" value={values.manufacturerUrl} onChange={e => setValues({ ...values, manufacturerUrl: e.target.value })} /></label>
  <label>Price ($)<input type="number" min="0" step="0.01" required value={values.price} onChange={e => setValues({ ...values, price: e.target.value })} /></label>
  <PersonalizationFields draft={personalization} onChange={setPersonalization} />
  {type.supportsArtwork && <DesignRows rows={designs} gallery={gallery.items} itemName={values.name} seasonId={seasonId} onUpload={file => gallery.upload(file)}
   onChange={(row, patch) => setDesigns(current => current.map(d => d.key === row.key ? { ...d, ...patch } : d))}
   onAdd={() => setDesigns(current => [...current, { key: crypto.randomUUID(), name: nextDesignName(current), frontArtworkId: null, backArtworkId: null }])}
   onRemove={row => setDesigns(current => current.filter(d => d.key !== row.key))} />}
  <section className="form-section"><h3>Colors and product photos</h3>
   <ColorRows rows={colors} onEdit={(row, patch) => setColors(current => current.map(c => c.key === row.key ? { ...c, ...patch } : c))}
    onAdd={() => setColors(current => [...current, { key: crypto.randomUUID(), name: nextColorName(current), hex: "#1349DF" }])}
    onRemove={row => { for (const side of ["front", "back"] as const) changePhoto(row.key, side, null); setColors(current => current.filter(c => c.key !== row.key)); }}
    photos={row => <div className="color-photos">{(["front", "back"] as const).map(side => <PhotoSlot key={side} colorName={row.name} side={side} url={photos[row.key]?.[side]?.url ?? null} required={side === "front" || (type.supportsArtwork && designs.some(d => d.backArtworkId))} onFile={file => changePhoto(row.key, side, file)} onRemove={() => changePhoto(row.key, side, null)} />)}</div>} />
   <p className="field-help">Product photos can also be added later in Manage merchandise. Front photos are needed before the season is published.</p>
  </section>
  <section className="form-section"><h3>Sizes</h3>
   <label>Sizes<input required maxLength={1000} value={values.sizes} onChange={e => setValues({ ...values, sizes: e.target.value })} /></label><p className="field-help">Separate labels with commas, such as Youth S or 4XL. Use “One size” for items without sizes. To give a size its own price, use Manage after adding.</p>
  </section>
 </fieldset><ErrorMessage error={error} /><div className="dialog-actions"><button className="primary" disabled={busy} type="submit">{busy ? "Adding…" : "Add merchandise"}</button><button className="secondary" type="button" disabled={busy} onClick={() => setType(null)}>Back</button></div>
 </form></Modal>;
}
