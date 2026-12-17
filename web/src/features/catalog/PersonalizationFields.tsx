"use client";
import type { PersonalizationView } from "../../domain/types";
import { MAX_PERSONALIZATION_LENGTH } from "../merch-types/personalization";
export type PersonalizationDraft = { personalizable: boolean; personalizationLabel: string; personalizationMaxLength: string; personalizationRequired: boolean };
export const blankPersonalization: PersonalizationDraft = { personalizable: false, personalizationLabel: "Name to add", personalizationMaxLength: "30", personalizationRequired: false };
export function personalizationDraft(rule: PersonalizationView | null): PersonalizationDraft {
 return rule ? { personalizable: true, personalizationLabel: rule.label, personalizationMaxLength: String(rule.maxLength), personalizationRequired: rule.required } : blankPersonalization;
}
/** Converts the draft to API fields, or throws a message the dialog can show. */
export function personalizationInput(draft: PersonalizationDraft) {
 const maxLength = Number(draft.personalizationMaxLength);
 if (draft.personalizable && (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > MAX_PERSONALIZATION_LENGTH)) throw { message: `Character limit must be a whole number from 1 to ${MAX_PERSONALIZATION_LENGTH}.` };
 return { personalizable: draft.personalizable, personalizationLabel: draft.personalizable ? draft.personalizationLabel : "", personalizationMaxLength: draft.personalizable ? maxLength : 30, personalizationRequired: draft.personalizable && draft.personalizationRequired };
}
export function PersonalizationFields({ draft, onChange }: { draft: PersonalizationDraft; onChange: (draft: PersonalizationDraft) => void }) {
 return <section className="personalization-settings"><h3>Personalization</h3>
  <label className="checkbox-label"><input type="checkbox" checked={draft.personalizable} onChange={e => onChange({ ...draft, personalizable: e.target.checked })} />Members can personalize this item</label>
  <p className="field-help">Members see a text field when they order this item, for example to add their name.</p>
  {draft.personalizable && <>
   <div className="form-row"><label>Field label<input required maxLength={40} value={draft.personalizationLabel} onChange={e => onChange({ ...draft, personalizationLabel: e.target.value })} /></label><label>Character limit<input type="number" min="1" max={MAX_PERSONALIZATION_LENGTH} step="1" required value={draft.personalizationMaxLength} onChange={e => onChange({ ...draft, personalizationMaxLength: e.target.value })} /></label></div>
   <label className="checkbox-label"><input type="checkbox" checked={draft.personalizationRequired} onChange={e => onChange({ ...draft, personalizationRequired: e.target.checked })} />Members must enter text</label>
  </>}
 </section>;
}
