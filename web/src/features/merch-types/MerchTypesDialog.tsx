"use client";
import { useState, type FormEvent } from "react";
import { Modal } from "../../components/Modal";
import type { MerchTypeView } from "../../domain/types";
import { catalogRequest } from "../catalog/api";
import { ErrorMessage, type SeasonError } from "../seasons/SeasonDialog";
import { MAX_PERSONALIZATION_LENGTH } from "./personalization";
type Draft = { name: string; personalizable: boolean; personalizationLabel: string; personalizationMaxLength: string; personalizationRequired: boolean };
const blank: Draft = { name: "", personalizable: false, personalizationLabel: "Name to add", personalizationMaxLength: "30", personalizationRequired: false };
function draftOf(type: MerchTypeView): Draft {
 return { name: type.name, personalizable: type.personalizable, personalizationLabel: type.personalizationLabel || blank.personalizationLabel, personalizationMaxLength: String(type.personalizationMaxLength), personalizationRequired: type.personalizationRequired };
}
export function personalizationSummary(type: MerchTypeView): string {
 if (!type.personalizable) return "No personalization";
 return `Personalization: “${type.personalizationLabel || "Personalization"}”, up to ${type.personalizationMaxLength} characters, ${type.personalizationRequired ? "required" : "optional"}`;
}
export function MerchTypesDialog({ types, csrfToken, onClose, onChanged }: { types: MerchTypeView[]; csrfToken: string; onClose: () => void; onChanged: () => Promise<void> }) {
 const [editing, setEditing] = useState<MerchTypeView | "new" | null>(null), [confirm, setConfirm] = useState<MerchTypeView | null>(null);
 const [draft, setDraft] = useState<Draft>(blank), [busy, setBusy] = useState(false), [error, setError] = useState<SeasonError | null>(null), [message, setMessage] = useState("");
 async function run(work: () => Promise<void>) { setBusy(true); setError(null); setMessage(""); try { await work(); } catch (e) { setError(e as SeasonError); } finally { setBusy(false); } }
 function open(target: MerchTypeView | "new") { setEditing(target); setDraft(target === "new" ? blank : draftOf(target)); setError(null); setMessage(""); }
 function save(event: FormEvent) {
  event.preventDefault();
  void run(async () => {
   const maxLength = Number(draft.personalizationMaxLength);
   if (draft.personalizable && (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > MAX_PERSONALIZATION_LENGTH)) throw { message: `Character limit must be a whole number from 1 to ${MAX_PERSONALIZATION_LENGTH}.` };
   const input = { name: draft.name, personalizable: draft.personalizable, personalizationLabel: draft.personalizable ? draft.personalizationLabel : "", personalizationMaxLength: draft.personalizable ? maxLength : 30, personalizationRequired: draft.personalizable && draft.personalizationRequired };
   const target = editing;
   if (target === "new") await catalogRequest<MerchTypeView>(csrfToken, "/api/admin/merch-types", "POST", input);
   else if (target) await catalogRequest<MerchTypeView>(csrfToken, `/api/admin/merch-types/${target.id}`, "PATCH", { ...input, expectedVersion: target.version });
   await onChanged(); setEditing(null); setMessage(target === "new" ? `Added ${input.name.trim()}` : `Saved ${input.name.trim()}`);
  });
 }
 function remove(type: MerchTypeView) {
  void run(async () => { await catalogRequest(csrfToken, `/api/admin/merch-types/${type.id}`, "DELETE", { expectedVersion: type.version }); await onChanged(); setConfirm(null); setMessage(`Deleted ${type.name}`); });
 }
 if (confirm) return <Modal title={`Delete ${confirm.name}?`} onClose={onClose} busy={busy}>
  <p>Delete the merchandise type “{confirm.name}”? Only types that no style uses can be deleted.</p><ErrorMessage error={error} />
  <div className="dialog-actions"><button className="danger" disabled={busy} onClick={() => remove(confirm)}>Yes, delete type</button><button className="secondary" disabled={busy} onClick={() => { setConfirm(null); setError(null); }}>Keep type</button></div>
 </Modal>;
 if (editing) return <Modal title={editing === "new" ? "Add a merchandise type" : `Edit ${editing.name}`} onClose={onClose} busy={busy}><form onSubmit={save}><fieldset disabled={busy}>
  <label>Type name<input autoFocus required maxLength={40} placeholder="Example: Pajamas" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
  <label className="checkbox-label"><input type="checkbox" checked={draft.personalizable} onChange={e => setDraft({ ...draft, personalizable: e.target.checked })} />Supports personalization</label>
  <p className="field-help">Members see a text field when they order this type, for example to add their name.</p>
  {draft.personalizable && <>
   <div className="form-row"><label>Field label<input required maxLength={40} value={draft.personalizationLabel} onChange={e => setDraft({ ...draft, personalizationLabel: e.target.value })} /></label><label>Character limit<input type="number" min="1" max={MAX_PERSONALIZATION_LENGTH} step="1" required value={draft.personalizationMaxLength} onChange={e => setDraft({ ...draft, personalizationMaxLength: e.target.value })} /></label></div>
   <label className="checkbox-label"><input type="checkbox" checked={draft.personalizationRequired} onChange={e => setDraft({ ...draft, personalizationRequired: e.target.checked })} />Members must enter text</label>
  </>}
  {editing !== "new" && editing.styleCount > 0 && <p className="field-help">{editing.styleCount} style{editing.styleCount === 1 ? " uses" : "s use"} this type. Existing orders keep the text they were placed with.</p>}
 </fieldset><ErrorMessage error={error} />
  <div className="dialog-actions"><button className="primary" type="submit" disabled={busy}>{busy ? "Saving…" : editing === "new" ? "Add type" : "Save type"}</button><button className="secondary" type="button" disabled={busy} onClick={() => { setEditing(null); setError(null); }}>Back to types</button></div>
 </form></Modal>;
 return <Modal title="Merchandise types" onClose={onClose} busy={busy}>
  <p>Types apply to every season. Each style belongs to one type.</p>
  <ul className="merch-type-list">{types.map(type => <li key={type.id}><div><strong>{type.name}</strong><small>{personalizationSummary(type)} · {type.styleCount} style{type.styleCount === 1 ? "" : "s"}</small></div><button className="secondary" disabled={busy} onClick={() => open(type)}>Edit</button><button className="text-button" disabled={busy || type.styleCount > 0 || types.length <= 1} title={type.styleCount > 0 ? "A style uses this type" : undefined} onClick={() => { setConfirm(type); setError(null); }}>Delete</button></li>)}</ul>
  <ErrorMessage error={error} />{message && <p role="status" className="saved-message">{message}</p>}
  <div className="dialog-actions"><button className="primary" disabled={busy} onClick={() => open("new")}>+ Add type</button><button className="secondary" disabled={busy} onClick={onClose}>Done</button></div>
 </Modal>;
}
