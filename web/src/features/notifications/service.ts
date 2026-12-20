import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client";
import type { RequestContext } from "../../domain/types";
import { AppError } from "../../domain/errors";
import { db, withTransaction } from "../../server/db";
import { resendAvailable } from "../../server/order-email";
import { MAX_NOTIFICATION_RECIPIENTS, type NotificationEvent, type NotificationRecipientView, type NotificationSettingsView } from "./events";

const recipientSchema = z.strictObject({
 email: z.string().trim().max(254).pipe(z.email()),
 newOrders: z.boolean(), orderEdited: z.boolean(), orderCancelled: z.boolean(),
});
export const notificationSettingsSchema = z.strictObject({ recipients: z.array(recipientSchema).max(MAX_NOTIFICATION_RECIPIENTS) });
const normalize = (email: string) => email.trim().toLowerCase();
const view = (r: NotificationRecipientView): NotificationRecipientView => ({ email: r.email, newOrders: r.newOrders, orderEdited: r.orderEdited, orderCancelled: r.orderCancelled });
function admin(ctx: RequestContext) { if (ctx.actor.role !== "admin") throw new AppError("FORBIDDEN", 403, "Administrator access is required."); }

export function createNotificationService(client: PrismaClient = db) {
 async function list() { return (await client.notificationRecipient.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] })).map(view); }
 return {
  async getSettings(ctx: RequestContext): Promise<NotificationSettingsView> {
   admin(ctx); return { recipients: await list(), emailConfigured: resendAvailable() };
  },
  /** Replaces the whole list, in the order given. */
  async saveSettings(ctx: RequestContext, raw: unknown): Promise<NotificationSettingsView> {
   admin(ctx);
   const parsed = notificationSettingsSchema.safeParse(raw);
   if (!parsed.success) {
    const fields = Object.fromEntries(parsed.error.issues.map(i => [i.path.join("."), i.path.at(-1) === "email" ? `Email ${Number(i.path[1]) + 1} is not a valid address.` : i.message]));
    throw new AppError("INVALID_INPUT", 422, "Please check the email addresses.", fields);
   }
   const seen = new Set<string>();
   for (const r of parsed.data.recipients) {
    const key = normalize(r.email);
    if (seen.has(key)) throw new AppError("DUPLICATE_RECIPIENT", 422, `${r.email} is listed more than once.`);
    seen.add(key);
   }
   await withTransaction(async tx => {
    await tx.notificationRecipient.deleteMany();
    for (const [position, r] of parsed.data.recipients.entries()) await tx.notificationRecipient.create({ data: { ...r, normalizedEmail: normalize(r.email), position } });
   }, client);
   return { recipients: await list(), emailConfigured: resendAvailable() };
  },
  /** Addresses that opted into one event. Never throws: notifications must not break orders. */
  async recipientsFor(event: NotificationEvent): Promise<string[]> {
   try { return (await client.notificationRecipient.findMany({ where: { [event]: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { email: true } })).map(r => r.email); }
   catch { return []; }
  },
 };
}
