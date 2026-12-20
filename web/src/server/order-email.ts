import { z } from "zod";
import type { OrderView } from "../domain/types";
import { formatUsd } from "../domain/money";
import { variantText } from "../features/merch-types/options";
import type { NotificationEvent } from "../features/notifications/events";
import { readConfig } from "./config";

/** Resend credentials and a valid sender, or null. Admin notifications need only these. */
function resendCredentials(env: NodeJS.ProcessEnv) {
 const apiKey = env.RESEND_API_KEY?.trim(), from = env.RESEND_FROM_EMAIL?.trim();
 if (!apiKey || !from || /[\r\n]/.test(from + apiKey)) return null;
 const mailbox = from.match(/^[^<>\r\n]+<([^<>]+)>$/)?.[1] ?? from;
 if (!z.email().safeParse(mailbox).success) return null;
 return { apiKey, from };
}
/** Member confirmations are also opt-in with their own flag. */
function resendConfig(env: NodeJS.ProcessEnv) {
 return env.ORDER_CONFIRMATION_EMAILS_ENABLED === "true" ? resendCredentials(env) : null;
}
export function resendAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
 return resendCredentials(env) !== null;
}
const lineText = (line: OrderView["lines"][number]) => `${line.quantity} × ${line.styleName} — ${[line.designName, variantText(line)].filter(Boolean).join(", ")}${line.personalization ? `, personalization “${line.personalization}”` : ""}: ${formatUsd(line.quantity * line.unitPriceCents)}`;
async function send(config: { apiKey: string; from: string }, idempotencyKey: string, message: { to: string[]; cc?: string[]; subject: string; text: string }) {
 const response = await fetch("https://api.resend.com/emails", {
  method: "POST", cache: "no-store", signal: AbortSignal.timeout(3000),
  headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
  body: JSON.stringify({ from: config.from, ...message }),
 });
 // Consume the body within the same timeout so a stalled response is bounded too.
 const result: unknown = await response.json();
 if (!response.ok || !result || typeof result !== "object" || !("id" in result) || typeof result.id !== "string") throw new Error("Email not accepted");
}

/** Only this boolean is exposed to the shop; credentials remain on the server. */
export function confirmationEmailsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
 return resendConfig(env) !== null;
}

/** Best effort, after commit. Never log provider bodies, credentials or recipients. */
export async function sendOrderConfirmation(order: OrderView, recipient: string, season: { name: string; closesOn: string }): Promise<void> {
 try {
  const config = resendConfig(process.env);
  if (!config) return;
  const text = [
   `Thanks, ${order.fullName}. Your SFBB Merch order is saved.`,
   `Order code: ${order.code}`, `Season: ${season.name}`, "",
   ...order.lines.map(lineText),
   "", `Total owed: ${formatUsd(order.amountOwedCents)}`,
   "Pay the band separately. No payment was collected.",
   `Save your code to find, edit or cancel your Open order through ${season.closesOn} (San Francisco time).`,
   "Sign in to the shop and choose Find my order. Keep this code private.",
  ].join("\n");
  await send(config, `order-confirmation/${order.id}`, { to: [recipient], subject: `SFBB Merch order ${order.code}`, text });
 } catch {
  console.warn("Order confirmation email failed; the order remains saved.");
 }
}

export type OrderActivity = "submitted" | "edited" | "cancelled" | "restored";
const activityEvent: Record<OrderActivity, NotificationEvent> = { submitted: "newOrders", edited: "orderEdited", cancelled: "orderCancelled", restored: "orderCancelled" };
export const notificationEventFor = (activity: OrderActivity) => activityEvent[activity];
const headlines: Record<OrderActivity, (order: OrderView) => { subject: string; intro: string }> = {
 submitted: o => ({ subject: `New order ${o.code} from ${o.fullName}`, intro: `${o.fullName} submitted a new order.` }),
 edited: o => ({ subject: `Order ${o.code} edited by ${o.fullName}`, intro: `${o.fullName} edited their order. These are the order details now.` }),
 cancelled: o => ({ subject: `Order ${o.code} cancelled by ${o.fullName}`, intro: `${o.fullName} cancelled their order.` }),
 restored: o => ({ subject: `Order ${o.code} restored by ${o.fullName}`, intro: `${o.fullName} restored their cancelled order.` }),
};
/**
 * One email per member action: To the first opted-in address, CC the rest.
 * Best effort, after commit; never logs recipients or bodies.
 */
export async function sendAdminNotification(activity: OrderActivity, order: OrderView, recipients: string[], season: { name: string }): Promise<void> {
 if (!recipients.length) return;
 try {
  const config = resendCredentials(process.env);
  if (!config) return;
  let adminLink = "";
  try { adminLink = `${readConfig(process.env).publicOrigin}/admin`; } catch { /* The link is optional. */ }
  const { subject, intro } = headlines[activity](order);
  const text = [
   intro, "",
   `Member: ${order.fullName}`, `Order code: ${order.code}`, `Season: ${season.name}`,
   ...(order.cancelled ? ["Status: Cancelled"] : []), "",
   ...order.lines.map(lineText),
   "", `Total owed: ${formatUsd(order.amountOwedCents)}`,
   ...(order.note.trim() ? ["", `Member note: ${order.note.trim()}`] : []),
   ...(adminLink ? ["", `Manage orders: ${adminLink}`] : []),
   "", "You get this email because an admin added your address under Notifications in the SFBB Merch admin panel.",
  ].join("\n");
  await send(config, `order-notification/${activity}/${order.id}/${order.version}`, { to: [recipients[0]], ...(recipients.length > 1 ? { cc: recipients.slice(1) } : {}), subject: `SFBB Merch: ${subject}`, text });
 } catch {
  console.warn("Order notification email failed; the order remains saved.");
 }
}
