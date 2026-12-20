import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { testDatabase, seedCatalog, galleryArtwork } from "../fixtures/database";
import { createOrderService } from "../../src/features/orders/service";
import { createNotificationService } from "../../src/features/notifications/service";
import type { RequestContext } from "../../src/domain/types";
let database: Awaited<ReturnType<typeof testDatabase>>, orders: ReturnType<typeof createOrderService>, notifications: ReturnType<typeof createNotificationService>, catalog: Awaited<ReturnType<typeof seedCatalog>>, member: RequestContext, admin: RequestContext;
let sent: Array<{ headers: Record<string, string>; body: { to: string[]; cc?: string[]; subject: string; text: string } }>;
beforeEach(async () => {
 database = await testDatabase(); catalog = await seedCatalog(database.client);
 const artwork = await galleryArtwork(database.client);
 await database.client.design.update({ where: { id: catalog.design.id }, data: { frontArtworkId: artwork.id } });
 await database.client.season.update({ where: { id: catalog.season.id }, data: { lifecycle: "PUBLISHED" } });
 const now = new Date("2026-10-14T12:00:00Z");
 const session = async (role: "member" | "admin") => ({ actor: { role, sessionId: (await database.client.session.create({ data: { tokenHash: randomUUID(), csrfTokenHash: "a".repeat(64), role, expiresAt: new Date("2030-01-01") } })).id }, now });
 member = await session("member"); admin = await session("admin");
 orders = createOrderService(database.client); notifications = createNotificationService(database.client);
 vi.stubEnv("ORDER_CONFIRMATION_EMAILS_ENABLED", "false");
 vi.stubEnv("RESEND_API_KEY", "re_test_key");
 vi.stubEnv("RESEND_FROM_EMAIL", "SFBB Merch <orders@example.com>");
 sent = [];
 vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => { sent.push({ headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) }); return Response.json({ id: `email-${sent.length}` }); });
});
afterEach(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); await database.close(); });
const line = () => ({ styleId: catalog.style.id, designId: catalog.design.id, colorId: catalog.color.id, sizeId: catalog.size.id, quantity: 2 });
const submit = () => orders.submitOrder(member, { seasonId: catalog.season.id, fullName: "Alex Morgan", note: "Pickup at rehearsal", lines: [line()] }, randomUUID());
const recipient = (email: string, events: Partial<Record<"newOrders" | "orderEdited" | "orderCancelled", boolean>> = {}) => ({ email, newOrders: false, orderEdited: false, orderCancelled: false, ...events });

it("lets admins save, reorder and clear recipients with per-event choices", async () => {
 expect(await notifications.getSettings(admin)).toEqual({ recipients: [], emailConfigured: true });
 const saved = await notifications.saveSettings(admin, { recipients: [recipient(" b@example.com ", { newOrders: true }), recipient("a@example.com", { orderEdited: true, orderCancelled: true })] });
 expect(saved.recipients).toEqual([recipient("b@example.com", { newOrders: true }), recipient("a@example.com", { orderEdited: true, orderCancelled: true })]);
 expect((await notifications.saveSettings(admin, { recipients: [saved.recipients[1], saved.recipients[0]] })).recipients.map(r => r.email)).toEqual(["a@example.com", "b@example.com"]);
 expect((await notifications.saveSettings(admin, { recipients: [] })).recipients).toEqual([]);
 vi.stubEnv("RESEND_API_KEY", "");
 expect((await notifications.getSettings(admin)).emailConfigured).toBe(false);
});

it("rejects members, bad addresses, duplicates and unknown fields without changing the list", async () => {
 await notifications.saveSettings(admin, { recipients: [recipient("keep@example.com", { newOrders: true })] });
 await expect(notifications.getSettings(member)).rejects.toMatchObject({ status: 403 });
 await expect(notifications.saveSettings(member, { recipients: [] })).rejects.toMatchObject({ status: 403 });
 for (const bad of [{ recipients: [recipient("not-an-email")] }, { recipients: [{ ...recipient("x@example.com"), orderRestored: true }] }, { recipients: [{ email: "x@example.com" }] }, { recipients: Array.from({ length: 21 }, (_, i) => recipient(`p${i}@example.com`)) }])
  await expect(notifications.saveSettings(admin, bad)).rejects.toMatchObject({ status: 422 });
 await expect(notifications.saveSettings(admin, { recipients: [recipient("Dup@example.com"), recipient("dup@EXAMPLE.com")] })).rejects.toMatchObject({ code: "DUPLICATE_RECIPIENT" });
 expect((await notifications.getSettings(admin)).recipients.map(r => r.email)).toEqual(["keep@example.com"]);
});

it("emails a new order once, To the first opted-in address and CC the rest, with the order details", async () => {
 await notifications.saveSettings(admin, { recipients: [recipient("first@example.com", { newOrders: true }), recipient("skip@example.com", { orderEdited: true }), recipient("second@example.com", { newOrders: true }), recipient("third@example.com", { newOrders: true })] });
 const key = randomUUID(), payload = { seasonId: catalog.season.id, fullName: "Alex Morgan", note: "Pickup at rehearsal", lines: [line()] };
 const [order] = await Promise.all([orders.submitOrder(member, payload, key), orders.submitOrder(member, payload, key)]);
 await orders.submitOrder(member, payload, key);
 expect(sent).toHaveLength(1);
 const [{ headers, body }] = sent;
 expect(body.to).toEqual(["first@example.com"]); expect(body.cc).toEqual(["second@example.com", "third@example.com"]);
 expect(body.subject).toBe(`SFBB Merch: New order ${order.code} from Alex Morgan`);
 for (const text of ["Alex Morgan", order.code, "Test season", "2 × Classic Tee", "$50.20", "Member note: Pickup at rehearsal"]) expect(body.text).toContain(text);
 expect(headers["Idempotency-Key"]).toBe(`order-notification/submitted/${order.id}/1`);
});

it("sends no CC for one recipient and nothing when no one opted in or email is not set up", async () => {
 await notifications.saveSettings(admin, { recipients: [recipient("only@example.com", { newOrders: true })] });
 await submit();
 expect(sent).toHaveLength(1); expect(sent[0].body).not.toHaveProperty("cc");
 await notifications.saveSettings(admin, { recipients: [recipient("only@example.com", { orderEdited: true })] });
 await submit(); expect(sent).toHaveLength(1);
 await notifications.saveSettings(admin, { recipients: [recipient("only@example.com", { newOrders: true })] });
 vi.stubEnv("RESEND_FROM_EMAIL", "");
 await submit(); expect(sent).toHaveLength(1);
});

it("emails member edits, cancels and restores to those who opted in, but never admin-panel changes", async () => {
 await notifications.saveSettings(admin, { recipients: [recipient("edits@example.com", { orderEdited: true }), recipient("cancels@example.com", { orderCancelled: true })] });
 const order = await submit(); expect(sent).toHaveLength(0);
 const edited = await orders.editMemberOrder(member, order.code, order.version, { fullName: "Alex Morgan", note: "", lines: [{ ...line(), quantity: 3, originalLineId: order.lines[0].id }] });
 expect(sent.at(-1)!.body).toMatchObject({ to: ["edits@example.com"], subject: `SFBB Merch: Order ${order.code} edited by Alex Morgan` });
 expect(sent.at(-1)!.body.text).toContain("3 × Classic Tee");
 const cancelled = await orders.cancelMemberOrder(member, order.code, edited.version);
 expect(sent.at(-1)!.body).toMatchObject({ to: ["cancels@example.com"], subject: `SFBB Merch: Order ${order.code} cancelled by Alex Morgan` });
 expect(sent.at(-1)!.body.text).toContain("Status: Cancelled");
 await orders.cancelMemberOrder(member, order.code, cancelled.version); // Already cancelled: no change, no email.
 const restored = await orders.restoreMemberOrder(member, order.code, cancelled.version);
 expect(sent.at(-1)!.body).toMatchObject({ to: ["cancels@example.com"], subject: `SFBB Merch: Order ${order.code} restored by Alex Morgan` });
 expect(sent).toHaveLength(3);
 const byAdmin = await orders.editAdminOrder(admin, order.id, restored.version, { fullName: "Alex Morgan", note: "", lines: [{ ...line(), unitPriceCents: 100, originalLineId: order.lines[0].id }] });
 const adminCancelled = await orders.cancelOrder(admin, order.id, byAdmin.version);
 await orders.restoreOrder(admin, order.id, adminCancelled.version);
 expect(sent).toHaveLength(3);
});

it("keeps the order saved when the notification email fails", async () => {
 await notifications.saveSettings(admin, { recipients: [recipient("first@example.com", { newOrders: true })] });
 const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
 vi.stubGlobal("fetch", async () => Response.json({ message: "Rejected" }, { status: 500 }));
 const order = await submit();
 expect(await database.client.order.count()).toBe(1); expect(order.code).toHaveLength(6);
 expect(warn).toHaveBeenCalledWith("Order notification email failed; the order remains saved.");
 expect(JSON.stringify(warn.mock.calls)).not.toContain("first@example.com");
});
