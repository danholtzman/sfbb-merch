import { z } from "zod";
import type { PersonalizationView } from "../../domain/types";
import { AppError } from "../../domain/errors";
export const DEFAULT_MERCH_TYPE_ID = "00000000-0000-4000-8000-000000000001";
export const MAX_PERSONALIZATION_LENGTH = 200;
export const cuts = ["classic", "fitted", "long", "bottle", "plain"] as const;
export const cutSchema = z.enum(cuts);
export const cutLabels: Record<(typeof cuts)[number], string> = { classic: "Regular short sleeve", fitted: "Fitted short sleeve", long: "Long sleeve", bottle: "Bottle", plain: "Plain (other items)" };
type TypeRecord = { personalizable: boolean; personalizationLabel: string; personalizationMaxLength: number; personalizationRequired: boolean };
export function personalizationOf(type: TypeRecord): PersonalizationView | null {
 return type.personalizable ? { label: type.personalizationLabel || "Personalization", maxLength: type.personalizationMaxLength, required: type.personalizationRequired } : null;
}
/** Trim and collapse whitespace so equal text always matches the same bag line. */
export function normalizePersonalization(text: string | undefined): string {
 return (text ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
}
/** Returns the stored text, or the reason the text is not allowed for this item. */
export function checkPersonalization(rule: PersonalizationView | null, raw: string | undefined): { text: string } | { error: string } {
 const text = normalizePersonalization(raw);
 if (!rule) return text ? { error: "This item does not support personalization." } : { text };
 if (rule.required && !text) return { error: `Enter ${rule.label.toLowerCase()} for this item.` };
 if ([...text].length > rule.maxLength) return { error: `${rule.label} can be at most ${rule.maxLength} characters.` };
 return { text };
}
export function assertPersonalization(rule: PersonalizationView | null, raw: string | undefined, itemName: string): string {
 const result = checkPersonalization(rule, raw);
 if ("error" in result) throw new AppError("INVALID_PERSONALIZATION", 422, `${itemName}: ${result.error}`);
 return result.text;
}
