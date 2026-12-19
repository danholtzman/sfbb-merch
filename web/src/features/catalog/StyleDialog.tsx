"use client";
import { useState } from "react";
import { BlankPhotos } from "../artwork/BlankPhotos";
import { Modal } from "../../components/Modal";
import { parseUsd } from "../../domain/money";
import type { Cut, MerchTypeView } from "../../domain/types";
import { cutLabels, cuts } from "../merch-types/personalization";
import { ColorRows, type ColorDraft } from "./ColorRows";
import { ErrorMessage, type SeasonError } from "../seasons/SeasonDialog";
import { catalogRequest } from "./api";
import { useGallery } from "../artwork/gallery-client";
import { DesignRows, nextDesignName, type DesignDraft } from "./DesignRows";
import type { CatalogStyle } from "./service";
import { PersonalizationFields, personalizationDraft, personalizationInput, type PersonalizationDraft } from "./PersonalizationFields";
export function StyleDialog({ types, style, csrfToken, onClose, onUpdated, onDeleted }: { types: MerchTypeView[]; style: CatalogStyle; csrfToken: string; onClose: () => void; onUpdated: (style: CatalogStyle) => Promise<void>; onDeleted: (id: string) => Promise<void> }) {
 const [description, setDescription] = useState(style.description), [manufacturerUrl, setManufacturerUrl] = useState(style.manufacturerUrl);
 const [typeId, setTypeId] = useState(style.typeId), [cut, setCut] = useState<Cut>(style.cut);
 const [personalization, setPersonalization] = useState<PersonalizationDraft>(personalizationDraft(style.personalization));
 // Types with and without artwork cannot be swapped, so offer only matching types.
 const typeOptions = types.filter(t => t.supportsArtwork === style.supportsArtwork);
 const [price, setPrice] = useState((style.unitPriceCents / 100).toFixed(2));
 const [colors, setColors] = useState<ColorDraft[]>(style.colors.map(c => ({ id: c.id, key: c.id, name: c.name, hex: c.hex })));
 const [busy, setBusy] = useState(false), [error, setError] = useState<SeasonError | null>(null), [message, setMessage] = useState("");
 const [confirm, setConfirm] = useState(false), [removing, setRemoving] = useState<DesignDraft | null>(null);
 const gallery = useGallery(csrfToken);
 const designRows: DesignDraft[] = style.designs.map(d => ({ key: d.id, id: d.id, name: d.name, frontArtworkId: d.frontArtworkId, backArtworkId: d.backArtworkId, frontAssetId: d.frontAssetId, backAssetId: d.backAssetId }));
 async function run(work: () => Promise<void>) { setBusy(true); setError(null); setMessage(""); try { await work(); } catch (e) { setError(e as SeasonError); } finally { setBusy(false); } }
 async function savePrice() {
  await run(async () => { const cents = parseUsd(price); if (cents === style.unitPriceCents) return; const next = await catalogRequest<CatalogStyle>(csrfToken, `/api/admin/styles/${style.id}/price`, "PATCH", { expectedVersion: style.version, unitPriceCents: cents }); await onUpdated(next); setPrice((next.unitPriceCents / 100).toFixed(2)); setMessage("Price saved"); });
 }
 async function saveDetails(event: React.FormEvent<HTMLFormElement>) {
  event.preventDefault();
  await run(async () => { const next = await catalogRequest<CatalogStyle>(csrfToken, `/api/admin/styles/${style.id}`, "PATCH", { expectedVersion: style.version, description, manufacturerUrl, typeId, cut, ...personalizationInput(personalization) }); await onUpdated(next); setDescription(next.description); setManufacturerUrl(next.manufacturerUrl); setTypeId(next.typeId); setCut(next.cut); setPersonalization(personalizationDraft(next.personalization)); setMessage("Merchandise details saved"); });
 }
 async function saveColors() {
  await run(async () => { const next = await catalogRequest<CatalogStyle>(csrfToken, `/api/admin/styles/${style.id}/colors`, "PATCH", { expectedVersion: style.version, colors: colors.map(({ id, name, hex }) => ({ ...(id ? { id } : {}), name, hex })) }); await onUpdated(next); setColors(next.colors.map(c => ({ id: c.id, key: c.id, name: c.name, hex: c.hex }))); setMessage("Colors saved"); });
 }
 async function saveDesign(row: DesignDraft, patch: Partial<DesignDraft>, message: string) {
  const design = style.designs.find(d => d.id === row.id); if (!design) return;
  await run(async () => { const next = { name: design.name, frontArtworkId: design.frontArtworkId, backArtworkId: design.backArtworkId, ...patch }; await onUpdated(await catalogRequest<CatalogStyle>(csrfToken, `/api/admin/designs/${design.id}`, "PATCH", { expectedVersion: design.version, name: next.name, frontArtworkId: next.frontArtworkId, backArtworkId: next.backArtworkId })); setMessage(message); });
 }
 async function addDesign() {
  await run(async () => { await onUpdated(await catalogRequest<CatalogStyle>(csrfToken, `/api/admin/styles/${style.id}/designs`, "POST", { expectedVersion: style.version, name: nextDesignName(designRows), frontArtworkId: null, backArtworkId: null })); setMessage("Design added"); });
 }
 async function removeDesign(row: DesignDraft) {
  const design = style.designs.find(d => d.id === row.id); if (!design) return;
  await run(async () => { await onUpdated(await catalogRequest<CatalogStyle>(csrfToken, `/api/admin/designs/${design.id}`, "DELETE", { expectedVersion: design.version })); setRemoving(null); setMessage("Design removed"); });
 }
 return <Modal title={confirm ? `Delete ${style.name}?` : `Manage ${style.name}`} onClose={onClose} busy={busy}>
  {confirm ? <><p>Delete “{style.name}” and its blank photos, placements, and unsent bag items? Its designs’ artwork stays in the gallery. Merchandise used by any order, including cancelled orders, cannot be deleted.</p><ErrorMessage error={error} /><div className="dialog-actions"><button className="danger" disabled={busy} onClick={() => void run(async () => { await catalogRequest(csrfToken, `/api/admin/styles/${style.id}`, "DELETE", { expectedVersion: style.version }); await onDeleted(style.id); })}>Yes, delete merchandise</button><button className="secondary" disabled={busy} onClick={() => { setConfirm(false); setError(null); }}>Keep merchandise</button></div></> : <>
   <form onSubmit={saveDetails}><fieldset disabled={busy}>
    <div className="form-row"><label>Merchandise type<select value={typeId} onChange={e => setTypeId(e.target.value)}>{typeOptions.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label><label>Placeholder shape<select value={cut} onChange={e => setCut(e.target.value as Cut)}>{cuts.map(c => <option key={c} value={c}>{cutLabels[c]}</option>)}</select></label></div>
    <label>Description<input maxLength={160} value={description} onChange={e => setDescription(e.target.value)} /></label>
    <label>Manufacturer URL (optional)<input type="url" maxLength={2048} placeholder="https://" value={manufacturerUrl} onChange={e => setManufacturerUrl(e.target.value)} /></label>
    <PersonalizationFields draft={personalization} onChange={setPersonalization} />
    <button className="secondary" type="submit">Save details</button>
   </fieldset></form>
   <fieldset disabled={busy}><label>Price ($)<input type="number" min="0" step="0.01" value={price} onChange={e => setPrice(e.target.value)} onBlur={() => void savePrice()} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
    <p className="field-help">Price saves when you leave the field. Existing order prices stay unchanged.</p>
    {style.supportsArtwork && (removing ? <section className="form-section"><h3>Remove {removing.name}?</h3><p>Members will no longer be able to choose “{removing.name}”, and its saved placements are deleted. Its artwork stays in the gallery.</p><div className="dialog-actions"><button type="button" className="danger" onClick={() => void removeDesign(removing)}>Yes, remove design</button><button type="button" className="secondary" onClick={() => setRemoving(null)}>Keep design</button></div></section>
     : <DesignRows rows={designRows} gallery={gallery.items} disabled={busy} lockedIds={style.orderedDesignIds} onUpload={file => gallery.upload(file)} onAdd={addDesign} onRemove={row => setRemoving(row)}
       onRename={(row, name) => saveDesign(row, { name }, "Design name saved")}
       onChange={(row, patch) => saveDesign(row, patch, "Design artwork saved")} />)}
    {style.supportsArtwork && <p className="field-help">Design changes save immediately.</p>}
    <section><h3>Available colors</h3><ColorRows rows={colors} setRows={setColors} orderedColorIds={style.orderedColorIds} /><button type="button" className="secondary" onClick={() => void saveColors()}>Save colors</button><p className="field-help colors-help">Remove stages a change. Save colors applies it; Done discards unsaved color changes.</p></section>
    <BlankPhotos style={style} csrfToken={csrfToken} run={run} onSaved={async (next, message) => { await onUpdated(next); setMessage(message); }} />
   </fieldset><ErrorMessage error={error} />{message && <p role="status" className="saved-message">{message}</p>}
   <div className="dialog-actions"><button className="primary" disabled={busy} onClick={onClose}>Done</button><button className="danger delete-season" disabled={busy} onClick={() => { setConfirm(true); setError(null); }}>Delete merchandise</button></div>
  </>}
 </Modal>;
}
