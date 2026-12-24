import { z } from "zod";
import type { PersonalizationView } from "../../domain/types";
import { centsSchema } from "../../domain/schemas";
import { AppError } from "../../domain/errors";
export const DEFAULT_MERCH_TYPE_ID = "00000000-0000-4000-8000-000000000001";
export const MAX_PERSONALIZATION_LENGTH = 200;
export const cuts = ["classic", "fitted", "long", "bottle", "plain"] as const;
export const cutSchema = z.enum(cuts);
export const cutLabels: Record<(typeof cuts)[number], string> = { classic: "Regular short sleeve", fitted: "Fitted short sleeve", long: "Long sleeve", bottle: "Bottle", plain: "Plain (other items)" };
export type PersonalizationRecord = { personalizable: boolean; personalizationLabel: string; personalizationMaxLength: number; personalizationRequired: boolean; personalizationPriceCents: number | null };
export function personalizationOf(item: PersonalizationRecord & { type: { personalizationPriceCents: number } }): PersonalizationView | null {
 return item.personalizable ? { label: item.personalizationLabel || "Personalization", maxLength: item.personalizationMaxLength, required: item.personalizationRequired, priceCents: item.personalizationPriceCents ?? item.type.personalizationPriceCents, ownPriceCents: item.personalizationPriceCents } : null;
}
/** Personalization settings an admin sets on each merchandise item. */
export const personalizationFieldsSchema = z.strictObject({
 personalizable: z.boolean().default(false),
 personalizationLabel: z.string().trim().max(40).default(""),
 personalizationMaxLength: z.number().int().min(1).max(MAX_PERSONALIZATION_LENGTH).default(30),
 personalizationRequired: z.boolean().default(false),
 /** Null uses the merchandise type's default cost. */
 personalizationPriceCents: centsSchema.nullable().default(null),
});
/** An item without personalization keeps no stale settings. */
export function personalizationData(input: z.output<typeof personalizationFieldsSchema>): PersonalizationRecord {
 return { personalizable: input.personalizable, personalizationLabel: input.personalizable ? input.personalizationLabel : "", personalizationMaxLength: input.personalizable ? input.personalizationMaxLength : 30, personalizationRequired: input.personalizable && input.personalizationRequired, personalizationPriceCents: input.personalizable ? input.personalizationPriceCents : null };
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
