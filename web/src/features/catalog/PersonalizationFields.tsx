"use client";
import type { PersonalizationView } from "../../domain/types";
import { formatUsd, parseUsd } from "../../domain/money";
import { MAX_PERSONALIZATION_LENGTH } from "../merch-types/personalization";
export type PersonalizationDraft = { personalizable: boolean; personalizationLabel: string; personalizationMaxLength: string; personalizationRequired: boolean; personalizationPrice: string };
export const blankPersonalization: PersonalizationDraft = { personalizable: false, personalizationLabel: "Name to add", personalizationMaxLength: "30", personalizationRequired: false, personalizationPrice: "" };
export function personalizationDraft(rule: PersonalizationView | null): PersonalizationDraft {
 return rule ? { personalizable: true, personalizationLabel: rule.label, personalizationMaxLength: String(rule.maxLength), personalizationRequired: rule.required, personalizationPrice: rule.ownPriceCents === null ? "" : (rule.ownPriceCents / 100).toFixed(2) } : blankPersonalization;
}
/** Writes a typed cost the way a saved one shows, so "5" and "5.00" count as the same. */
export function tidyPersonalization(draft: PersonalizationDraft): PersonalizationDraft {
 const price = draft.personalizationPrice.trim();
 return { ...draft, personalizationPrice: /^\d+(\.\d{1,2})?$/.test(price) ? (parseUsd(price) / 100).toFixed(2) : price };
}
/** Converts the draft to API fields, or throws a message the dialog can show. */
export function personalizationInput(draft: PersonalizationDraft) {
 const maxLength = Number(draft.personalizationMaxLength);
 if (draft.personalizable && (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > MAX_PERSONALIZATION_LENGTH)) throw { message: `Character limit must be a whole number from 1 to ${MAX_PERSONALIZATION_LENGTH}.` };
 return { personalizable: draft.personalizable, personalizationLabel: draft.personalizable ? draft.personalizationLabel : "", personalizationMaxLength: draft.personalizable ? maxLength : 30, personalizationRequired: draft.personalizable && draft.personalizationRequired, personalizationPriceCents: draft.personalizable && draft.personalizationPrice.trim() ? parseUsd(draft.personalizationPrice.trim()) : null };
}
/** typeName and defaultCents: the merchandise type's default cost, used while this item's own is blank. */
export function PersonalizationFields({ draft, typeName, defaultCents, onChange }: { draft: PersonalizationDraft; typeName: string; defaultCents: number; onChange: (draft: PersonalizationDraft, saveNow?: boolean) => void }) {
 return <section className="personalization-settings"><h3>Personalization</h3>
  <label className="checkbox-label"><input type="checkbox" checked={draft.personalizable} onChange={e => onChange({ ...draft, personalizable: e.target.checked })} />Members can personalize this item</label>
  <p className="field-help">Members see a text field when they order this item, for example to add their name.</p>
  {draft.personalizable && <>
   <div className="form-row"><label>Field label<input required maxLength={40} value={draft.personalizationLabel} onChange={e => onChange({ ...draft, personalizationLabel: e.target.value })} /></label><label>Character limit<input type="number" min="1" max={MAX_PERSONALIZATION_LENGTH} step="1" required value={draft.personalizationMaxLength} onChange={e => onChange({ ...draft, personalizationMaxLength: e.target.value })} /></label></div>
   <div className="personalization-cost"><label>Extra cost<div className="money-input"><span aria-hidden="true">$</span><input aria-label="Extra cost" type="number" min="0" step="0.01" placeholder={`${(defaultCents / 100).toFixed(2)} default`} value={draft.personalizationPrice} onChange={e => onChange({ ...draft, personalizationPrice: e.target.value })} /></div></label>
    {draft.personalizationPrice !== "" && <button type="button" className="text-button link" onClick={() => onChange({ ...draft, personalizationPrice: "" }, true)}>Use default</button>}</div>
   <p className="field-help">{draft.personalizationPrice === "" ? `Blank uses the ${typeName} default of ${formatUsd(defaultCents)}. Enter 0 for no charge.` : `Used instead of the ${typeName} default of ${formatUsd(defaultCents)}. Enter 0 for no charge.`}</p>
   <label className="checkbox-label"><input type="checkbox" checked={draft.personalizationRequired} onChange={e => onChange({ ...draft, personalizationRequired: e.target.checked })} />Members must enter text</label>
  </>}
 </section>;
}
