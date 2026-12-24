import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { testDatabase, seedCatalog, galleryArtwork } from "../fixtures/database";
import { createOrderService } from "../../src/features/orders/service";
import type { RequestContext } from "../../src/domain/types";
let database: Awaited<ReturnType<typeof testDatabase>>, service: ReturnType<typeof createOrderService>, catalog: Awaited<ReturnType<typeof seedCatalog>>, member: RequestContext, admin: RequestContext;
beforeEach(async () => {
 database = await testDatabase(); catalog = await seedCatalog(database.client);
 const artwork = await galleryArtwork(database.client);
 await database.client.design.update({ where: { id: catalog.design.id }, data: { frontArtworkId: artwork.id, backArtworkId: artwork.id } });
 await database.client.season.update({ where: { id: catalog.season.id }, data: { lifecycle: "PUBLISHED" } });
 const now = new Date("2026-10-14T12:00:00Z");
 const session = async (role: "member" | "admin") => ({ actor: { role, sessionId: (await database.client.session.create({ data: { tokenHash: randomUUID(), csrfTokenHash: "a".repeat(64), role, expiresAt: new Date("2030-01-01") } })).id }, now });
 member = await session("member"); admin = await session("admin"); service = createOrderService(database.client);
});
afterEach(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); await database.close(); });
const line = () => ({ styleId: catalog.style.id, designId: catalog.design.id, colorId: catalog.color.id, sizeId: catalog.size.id, quantity: 2 });
const input = () => ({ seasonId: catalog.season.id, fullName: "  Alex Morgan  ", note: " Rehearsal pickup ", lines: [line()] });
const submit = () => service.submitOrder(member, input(), randomUUID());
it("merges identical variants and computes integer-cent server prices with trimmed name/note", async () => {
 const result = await service.submitOrder(member, { ...input(), lines: [line(), { ...line(), quantity: 1 }] }, randomUUID());
 expect(result).toMatchObject({ fullName: "Alex Morgan", note: "Rehearsal pickup", amountOwedCents: 7530, progress: "OPEN", cancelled: false, version: 1 });
 expect(result.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
 expect(result.lines).toHaveLength(1); expect(result.lines[0]).toMatchObject({ quantity: 3, unitPriceCents: 2510, colorName: "Blue", colorHex: "#1247ED" });
});
it("rejects malformed quantities, empty lines, oversized names/notes, client prices, cross-season and unavailable variants", async () => {
 const other = await seedCatalog(database.client);
 for (const bad of [{ ...input(), lines: [] }, { ...input(), fullName: " " }, { ...input(), fullName: "x".repeat(101) }, { ...input(), note: "x".repeat(2001) }, { ...input(), lines: [{ ...line(), quantity: 0 }] }, { ...input(), lines: [{ ...line(), quantity: 1.5 }] }, { ...input(), lines: [{ ...line(), unitPriceCents: 0 }] }, { ...input(), lines: [{ ...line(), colorId: other.color.id }] }, { ...input(), lines: [{ ...line(), designId: other.design.id }] }]) await expect(service.submitOrder(member, bad, randomUUID())).rejects.toMatchObject({ status: 422 });
 expect(await database.client.order.count()).toBe(0);
 const withoutNote = { seasonId: catalog.season.id, fullName: "Member", lines: [line()] };
 expect((await service.submitOrder(member, withoutNote, randomUUID())).note).toBe("");
});
it("one order survives concurrent duplicate checkout; normalized retries replay and changed payload conflicts", async () => {
 const key = randomUUID();
 const [a,b] = await Promise.all([service.submitOrder(member, input(), key), service.submitOrder(member, input(), key)]);
 expect(a.id).toBe(b.id); expect(await database.client.order.count()).toBe(1);
 expect((await service.submitOrder(member, { ...input(), fullName: "Alex Morgan", lines: [{ ...line(), quantity: 1 }, { ...line(), quantity: 1 }] }, key)).id).toBe(a.id);
 await expect(service.submitOrder(member, { ...input(), note: "Changed" }, key)).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
 expect((await service.submitOrder(admin, input(), key)).id).not.toBe(a.id);
});
it("retries cryptographic-code collisions and aborts exhausted retries without partial orders", async () => {
 const first = await createOrderService(database.client, { generateCode: () => "ABC234" }).submitOrder(member, input(), randomUUID());
 let count = 0; const second = await createOrderService(database.client, { generateCode: () => ++count < 3 ? first.code : "DEF567" }).submitOrder(member, input(), randomUUID());
 expect(second.code).toBe("DEF567"); expect(count).toBe(3);
 await expect(createOrderService(database.client, { generateCode: () => first.code }).submitOrder(member, input(), randomUUID())).rejects.toMatchObject({ code: "CODE_UNAVAILABLE" });
 expect(await database.client.order.count()).toBe(2);
});
it("checks published LA windows inside the transaction, including exact spring/fall DST midnight", async () => {
 await database.client.season.update({ where: { id: catalog.season.id }, data: { opensOn: "2026-11-01", closesOn: "2026-11-01" } });
 for (const date of ["2026-11-01T06:59:59Z", "2026-11-02T08:00:00Z"]) await expect(service.submitOrder({ ...member, now: new Date(date) }, input(), randomUUID())).rejects.toMatchObject({ code: "ORDERING_CLOSED" });
 expect((await service.submitOrder({ ...member, now: new Date("2026-11-02T07:59:59Z") }, input(), randomUUID())).id).toBeTruthy();
 await database.client.season.update({ where: { id: catalog.season.id }, data: { opensOn: "2027-03-14", closesOn: "2027-03-14" } });
 expect((await service.submitOrder({ ...member, now: new Date("2027-03-14T08:00:00Z") }, input(), randomUUID())).id).toBeTruthy();
 await expect(createOrderService(database.client, { now: () => new Date("2027-03-15T07:00:00Z") }).submitOrder({ ...member, now: new Date("2027-03-14T08:00:00Z") }, input(), randomUUID())).rejects.toMatchObject({ code: "ORDERING_CLOSED" });
});
it("rejects draft/archived/preview creation, while identical retries after closing return the original order", async () => {
 const key = randomUUID(), first = await service.submitOrder(member, input(), key);
 await expect(service.submitOrder({ ...admin, preview: true }, input(), randomUUID())).rejects.toMatchObject({ code: "PREVIEW_ONLY" });
 for (const lifecycle of ["DRAFT", "ARCHIVED"] as const) {
  await database.client.season.update({ where: { id: catalog.season.id }, data: { lifecycle } });
  await expect(service.submitOrder(admin, input(), randomUUID())).rejects.toMatchObject({ code: "ORDERING_CLOSED" });
 }
 expect((await service.submitOrder(member, input(), key)).id).toBe(first.id);
});
it("member edits preserve historical prices/colors while new lines use the changed current catalog", async () => {
 const first = await submit();
 await database.client.merchandiseStyle.update({ where: { id: catalog.style.id }, data: { unitPriceCents: 3200 } });
 await database.client.styleColor.update({ where: { id: catalog.color.id }, data: { name: "Midnight", hex: "#000001" } });
 const edited = await service.editMemberOrder(member, first.code, first.version, { fullName: "Alex revised", note: "", lines: [{ ...line(), originalLineId: first.lines[0].id, quantity: 3 }, { ...line(), quantity: 1 }] });
 expect(edited.code).toBe(first.code); expect(edited.amountOwedCents).toBe(10730); expect(edited.lines).toHaveLength(2);
 expect(edited.lines[0]).toMatchObject({ id: first.lines[0].id, unitPriceCents: 2510, colorName: "Blue", colorHex: "#1247ED" });
 expect(edited.lines[1]).toMatchObject({ unitPriceCents: 3200, colorName: "Midnight", colorHex: "#000001" });
});
it("simultaneous edits fail stale without overwriting; foreign original line IDs and duplicate IDs are rejected", async () => {
 const first = await submit(), second = await submit();
 const edit = { fullName: "Changed", note: "", lines: [{ ...line(), originalLineId: first.lines[0].id }] };
 const results = await Promise.allSettled([service.editMemberOrder(member, first.code, 1, edit), service.editMemberOrder(member, first.code, 1, edit)]);
 expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1); expect(results.find(r => r.status === "rejected")).toMatchObject({ reason: { code: "STALE_VERSION" } });
 await expect(service.editMemberOrder(member, second.code, 1, edit)).rejects.toMatchObject({ status: 422 });
 await expect(service.editMemberOrder(member, first.code, 2, { ...edit, lines: [edit.lines[0], edit.lines[0]] })).rejects.toMatchObject({ status: 422 });
});
it("member edits/cancel/restore require open window and OPEN progress; cancelled Open can be restored", async () => {
 const first = await submit(), cancelled = await service.cancelOrder(member, first.code, 1);
 expect(cancelled.amountOwedCents).toBe(0); expect(cancelled.lines).toEqual(first.lines);
 const restored = await service.restoreOrder(member, first.code, cancelled.version); expect(restored.progress).toBe("OPEN"); expect(restored.amountOwedCents).toBe(5020);
 const delivered = await service.setOrderProgress(admin, first.id, restored.version, "DELIVERED_UNPAID");
 for (const operation of [() => service.cancelOrder(member, first.code, delivered.version), () => service.editMemberOrder(member, first.code, delivered.version, { fullName: "No", note: "", lines: [line()] })]) await expect(operation()).rejects.toMatchObject({ code: "ORDER_LOCKED" });
 const closed = { ...member, now: new Date("2026-11-01T08:00:00Z") };
 await expect(service.restoreOrder(closed, first.code, delivered.version)).rejects.toMatchObject({ code: "ORDER_LOCKED" });
});
it("admins edit closed/Complete orders with explicit prices and restore retained progress; corrections go both directions", async () => {
 const first = await submit(); const complete = await service.setOrderProgress(admin, first.id, 1, "COMPLETE"); expect(complete.amountOwedCents).toBe(0);
 await database.client.styleColor.update({ where: { id: catalog.color.id }, data: { name: "Renamed", hex: "#000000" } });
 const closedAdmin = { ...admin, now: new Date("2026-11-01T08:00:00Z") };
 const edited = await service.editAdminOrder(closedAdmin, first.id, complete.version, { fullName: "Admin revised", note: "", lines: [{ ...line(), originalLineId: first.lines[0].id, unitPriceCents: 0 }] });
 expect(edited).toMatchObject({ code: first.code, progress: "COMPLETE", cancelled: false }); expect(edited.lines[0]).toMatchObject({ colorName: "Blue", colorHex: "#1247ED", unitPriceCents: 0 });
 const cancelled = await service.cancelOrder(closedAdmin, first.id, edited.version), restored = await service.restoreOrder(closedAdmin, first.id, cancelled.version); expect(restored.progress).toBe("COMPLETE");
 const reopened = await service.setOrderProgress(closedAdmin, first.id, restored.version, "OPEN"); expect(reopened.progress).toBe("OPEN");
 await expect(service.editAdminOrder(member, first.id, reopened.version, { fullName: "No", lines: [{ ...line(), unitPriceCents: 0 }] })).rejects.toMatchObject({ status: 403 });
});
it("lookup normalizes valid codes, commits failed-attempt limits per session/address, and remains usable after close", async () => {
 const first = await submit(); expect((await service.lookupOrder({ ...member, now: new Date("2026-11-10") }, ` ${first.code.toLowerCase()} `)).id).toBe(first.id);
 const limited = createOrderService(database.client, { address: "127.0.0.1" });
 for (let i=0;i<10;i++) await expect(limited.lookupOrder(member, i % 2 ? "ZZZ999" : "bad!")).rejects.toMatchObject({ code: "ORDER_NOT_FOUND", status: 404 });
 await expect(limited.lookupOrder(member, first.code)).rejects.toMatchObject({ status: 429 });
 expect((await limited.lookupOrder({ ...member, now: new Date(member.now.getTime()+15*60*1000) }, first.code)).id).toBe(first.id);
 expect((await limited.lookupOrder(admin, first.code)).id).toBe(first.id);
});
it("rejects unsafe total arithmetic and stale/revoked sessions without persisting an order", async () => {
 await database.client.merchandiseStyle.update({ where: { id: catalog.style.id }, data: { unitPriceCents: 2147483647 } });
 await expect(service.submitOrder(member, { ...input(), lines: [{ ...line(), quantity: 2147483647 }] }, randomUUID())).rejects.toMatchObject({ status: 422 });
 await database.client.session.delete({ where: { id: member.actor.sessionId } });
 await expect(service.submitOrder(member, input(), randomUUID())).rejects.toMatchObject({ status: 401 }); expect(await database.client.order.count()).toBe(0);
});
it("failed member mutation code guesses share the lookup limit", async () => {
 const first = await submit();
 for (let i=0;i<10;i++) await expect(service.cancelOrder(member, "ZZZ999", 1)).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
 await expect(service.lookupOrder(member, first.code)).rejects.toMatchObject({ code: "LOOKUP_THROTTLED" });
});

it("checkout catalog version rejects a price race before creating an order, but permits cached replay", async () => {
 const payload = input(), key = randomUUID();
 await expect(service.submitOrder({ ...member, expectedCatalogVersion: 99 }, payload, key)).rejects.toMatchObject({ code: "CATALOG_CHANGED", status: 409 });
 expect(await database.client.order.count()).toBe(0);
 const order = await service.submitOrder({ ...member, expectedCatalogVersion: 1 }, payload, key);
 await database.client.season.update({ where: { id: catalog.season.id }, data: { version: { increment: 1 } } });
 expect((await service.submitOrder({ ...member, expectedCatalogVersion: 1 }, payload, key)).id).toBe(order.id);
});

function enableEmail() {
 vi.stubEnv("ORDER_CONFIRMATION_EMAILS_ENABLED", "true");
 vi.stubEnv("RESEND_API_KEY", "re_test_key");
 vi.stubEnv("RESEND_FROM_EMAIL", "SFBB Merch <orders@example.com>");
}
it("sends the committed order once across concurrent checkout retries without exposing the recipient", async () => {
 enableEmail();
 const requests: Array<{ url: string; init: RequestInit }> = [];
 vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
  expect(await database.client.order.count()).toBe(1);
  expect(await database.client.idempotencyRecord.count()).toBe(1);
  requests.push({ url, init }); return Response.json({ id: "email-123" });
 });
 const payload = { ...input(), confirmationEmail: " member@example.com " }, key = randomUUID();
 const [first, retry] = await Promise.all([service.submitOrder(member, payload, key), service.submitOrder(member, payload, key)]);
 expect(first).toEqual(retry); expect(requests).toHaveLength(1);
 expect(requests[0].url).toBe("https://api.resend.com/emails");
 expect(requests[0].init.headers).toMatchObject({ Authorization: "Bearer re_test_key", "Idempotency-Key": `order-confirmation/${first.id}` });
 const message = JSON.parse(requests[0].init.body as string);
 expect(message).toMatchObject({ from: "SFBB Merch <orders@example.com>", to: ["member@example.com"] });
 expect(message.text).toContain(first.code); expect(message.text).toContain("$50.20");
 expect(message.text).toContain("Classic Tee"); expect(message.text).toContain("Test season");
 expect(message.text).toContain("No payment was collected");
 expect(JSON.stringify(await service.lookupOrder(member, first.code))).not.toContain("member@example.com");
 expect((await database.client.idempotencyRecord.findFirstOrThrow()).responseJson).not.toContain("member@example.com");
 await expect(service.submitOrder(member, { ...payload, confirmationEmail: "other@example.com" }, key)).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
});
it.each(["disabled", "missing-key", "missing-sender", "invalid-sender", "no-recipient"])("completes checkout without a network request when email is %s", async mode => {
 enableEmail();
 if (mode === "disabled") vi.stubEnv("ORDER_CONFIRMATION_EMAILS_ENABLED", "false");
 if (mode === "missing-key") vi.stubEnv("RESEND_API_KEY", "");
 if (mode === "missing-sender") vi.stubEnv("RESEND_FROM_EMAIL", "");
 if (mode === "invalid-sender") vi.stubEnv("RESEND_FROM_EMAIL", "invalid\r\nBcc: victim@example.com");
 const network = vi.fn(() => { throw new Error("Unexpected network request"); }); vi.stubGlobal("fetch", network);
 const order = await service.submitOrder(member, { ...input(), ...(mode === "no-recipient" ? {} : { confirmationEmail: "member@example.com" }) }, randomUUID());
 expect(order.code).toHaveLength(6); expect(network).not.toHaveBeenCalled();
});
it.each(["http", "network", "timeout"])("preserves order completion and retry replay after an email %s failure", async mode => {
 enableEmail(); vi.spyOn(console, "warn").mockImplementation(() => {});
 vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
  if (mode === "http") return Response.json({ message: "Rejected" }, { status: 429 });
  if (mode === "timeout") return new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason), { once: true }));
  throw new Error("network error with private details");
 });
 const payload = { ...input(), confirmationEmail: "member@example.com" }, key = randomUUID();
 const order = await service.submitOrder(member, payload, key);
 expect((await service.submitOrder(member, payload, key)).id).toBe(order.id);
 expect(await database.client.order.count()).toBe(1);
 expect((await service.lookupOrder(member, order.code)).amountOwedCents).toBe(5020);
}, 5000);
it("rejects malformed recipients before creating an order and accepts blank email as no opt-in", async () => {
 for (const confirmationEmail of ["bad", "a@example.com,b@example.com", "a@example.com\r\nBcc: b@example.com", "a".repeat(255)+"@example.com"]) {
  await expect(service.submitOrder(member, { ...input(), confirmationEmail }, randomUUID())).rejects.toMatchObject({ code: "INVALID_INPUT" });
 }
 expect(await database.client.order.count()).toBe(0);
 const key = randomUUID(), order = await service.submitOrder(member, input(), key);
 expect((await service.submitOrder(member, { ...input(), confirmationEmail: " " }, key)).id).toBe(order.id);
});

it("accepts checkout and member edits with front-only artwork and no blank photos", async () => {
 await database.client.design.update({ where: { id: catalog.design.id }, data: { backArtworkId: null } });
 const order = await submit();
 expect(order).toMatchObject({ amountOwedCents: 5020 });
 const edited = await service.editMemberOrder(member, order.code, order.version, { fullName: order.fullName, note: order.note, lines: [{ ...line(), quantity: 3 }] });
 expect(edited).toMatchObject({ amountOwedCents: 7530 });
});
async function personalize(settings: { required?: boolean; maxLength?: number } = {}) {
 await database.client.merchandiseStyle.update({ where: { id: catalog.style.id }, data: { personalizable: true, personalizationLabel: "Name to add", personalizationMaxLength: settings.maxLength ?? 10, personalizationRequired: settings.required ?? false } });
}
it("orders merchandise whose type has no artwork without a design", async () => {
 const type = await database.client.merchType.create({ data: { name: "Bottle", normalizedName: "bottle", supportsArtwork: false, updatedAt: new Date() } });
 await database.client.design.deleteMany({ where: { styleId: catalog.style.id } });
 await database.client.merchandiseStyle.update({ where: { id: catalog.style.id }, data: { typeId: type.id } });
 await expect(service.submitOrder(member, input(), randomUUID())).rejects.toMatchObject({ code: "INVALID_VARIANT" });
 const order = await service.submitOrder(member, { ...input(), lines: [{ ...line(), designId: null }] }, randomUUID());
 expect(order.lines[0]).toMatchObject({ designId: null, designName: "", quantity: 2 });
 const edited = await service.editAdminOrder(admin, order.id, order.version, { fullName: "Alex", lines: [{ ...line(), designId: null, quantity: 3, unitPriceCents: 100, originalLineId: order.lines[0].id }] });
 expect(edited.lines[0]).toMatchObject({ designId: null, quantity: 3, unitPriceCents: 100 });
});
it("saves trimmed personalization per line and keeps different text on separate lines", async () => {
 await personalize();
 const order = await service.submitOrder(member, { ...input(), lines: [{ ...line(), personalization: "  Alex   M " }, { ...line(), quantity: 1, personalization: "Alex M" }, { ...line(), quantity: 1, personalization: "Sam" }, { ...line(), quantity: 1 }] }, randomUUID());
 expect(order.lines.map(l => [l.personalization, l.quantity])).toEqual([["Alex M", 3], ["Sam", 1], ["", 1]]);
 expect(order.amountOwedCents).toBe(2510 * 5);
 const edited = await service.editMemberOrder(member, order.code, order.version, { fullName: "Alex", lines: [{ ...line(), quantity: 3, personalization: "Alex M", originalLineId: order.lines[0].id }, { ...line(), quantity: 1, personalization: "Jo", originalLineId: order.lines[1].id }] });
 expect(edited.lines.map(l => [l.personalization, l.quantity])).toEqual([["Alex M", 3], ["Jo", 1]]);
 expect(edited.lines[0].id).toBe(order.lines[0].id);
 const admined = await service.editAdminOrder(admin, order.id, edited.version, { fullName: "Alex", lines: edited.lines.map(l => ({ styleId: l.styleId, designId: l.designId, colorId: l.colorId, sizeId: l.sizeId, quantity: l.quantity, unitPriceCents: 0, personalization: l.personalization, originalLineId: l.id })) });
 expect(admined.lines.map(l => l.personalization)).toEqual(["Alex M", "Jo"]);
});
it("rejects personalization that breaks the item's rules", async () => {
 for (const bad of [{ ...line(), personalization: "Alex" }]) await expect(service.submitOrder(member, { ...input(), lines: [bad] }, randomUUID())).rejects.toMatchObject({ code: "INVALID_PERSONALIZATION" });
 await personalize({ required: true, maxLength: 5 });
 for (const bad of [line(), { ...line(), personalization: "   " }, { ...line(), personalization: "Alexander" }]) await expect(service.submitOrder(member, { ...input(), lines: [bad] }, randomUUID())).rejects.toMatchObject({ code: "INVALID_PERSONALIZATION" });
 expect((await service.submitOrder(member, { ...input(), lines: [{ ...line(), personalization: "Zoë🎺" }] }, randomUUID())).lines[0].personalization).toBe("Zoë🎺");
 expect(await database.client.order.count()).toBe(1);
});
it("charges a size's own price and the default price for other sizes", async () => {
 const big = await database.client.styleSize.create({ data: { styleId: catalog.style.id, label: "2XL", normalizedLabel: "2xl", position: 1, priceCents: 2800 } });
 const result = await service.submitOrder(member, { ...input(), lines: [line(), { ...line(), sizeId: big.id, quantity: 1 }] }, randomUUID());
 expect(result.lines.map(l => [l.sizeLabel, l.unitPriceCents])).toEqual([["L", 2510], ["2XL", 2800]]);
 expect(result.amountOwedCents).toBe(2510 * 2 + 2800);
});
it("keeps blank color and size names on lines of items whose type hides them", async () => {
 const style = await database.client.merchandiseStyle.findUniqueOrThrow({ where: { id: catalog.style.id } });
 await database.client.merchType.update({ where: { id: style.typeId }, data: { hasColors: false } });
 const colorless = (await submit()).lines[0];
 expect(colorless).toMatchObject({ colorName: "", sizeLabel: expect.any(String), colorHex: "#1247ED" });
 expect(colorless.sizeLabel).not.toBe("");
 await database.client.merchType.update({ where: { id: style.typeId }, data: { hasColors: true, hasSizes: false } });
 expect((await submit()).lines[0]).toMatchObject({ colorName: "Blue", sizeLabel: "" });
});
it("admins permanently delete orders with a current version; members cannot, and checkout retries do not recreate them", async () => {
 const key = randomUUID(), first = await service.submitOrder(member, input(), key), second = await submit();
 await expect(service.deleteOrder(member, first.id, first.version)).rejects.toMatchObject({ code: "FORBIDDEN" });
 await expect(service.deleteOrder(admin, first.id, first.version + 1)).rejects.toMatchObject({ code: "STALE_VERSION" });
 expect(await service.deleteOrder(admin, first.id, first.version)).toEqual({ id: first.id });
 expect(await database.client.order.findUnique({ where: { id: first.id } })).toBeNull();
 expect(await database.client.orderLine.count({ where: { orderId: first.id } })).toBe(0);
 await expect(service.lookupOrder(member, first.code)).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
 await expect(service.deleteOrder(admin, first.id, first.version)).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
 expect((await service.listOrders(admin, catalog.season.id)).map(o => o.id)).toEqual([second.id]);
 await service.submitOrder(member, input(), key);
 expect(await database.client.order.count()).toBe(1);
 const cancelled = await service.cancelOrder(admin, second.id, second.version);
 await service.deleteOrder(admin, second.id, cancelled.version);
 expect(await database.client.order.count()).toBe(0);
});
it("charges personalization at the type's default or the item's own cost, and keeps the price of placed orders", async () => {
 await personalize();
 const style = await database.client.merchandiseStyle.findUniqueOrThrow({ where: { id: catalog.style.id } });
 await database.client.merchType.update({ where: { id: style.typeId }, data: { personalizationPriceCents: 1000 } });
 const lines = [{ ...line(), quantity: 1, personalization: "Alex" }, { ...line(), quantity: 1, personalization: "  " }];
 const order = await service.submitOrder(member, { ...input(), lines }, randomUUID());
 expect(order.lines.map(l => [l.personalization, l.unitPriceCents])).toEqual([["Alex", 3510], ["", 2510]]);
 expect(order.amountOwedCents).toBe(6020);
 await database.client.merchandiseStyle.update({ where: { id: style.id }, data: { personalizationPriceCents: 1500 } });
 // The unchanged line keeps its price; a line whose text changes is priced again.
 const edited = await service.editMemberOrder(member, order.code, order.version, { fullName: "Alex", lines: [{ ...lines[0], quantity: 2, originalLineId: order.lines[0].id }, { ...line(), quantity: 1, personalization: "Sam", originalLineId: order.lines[1].id }] });
 expect(edited.lines.map(l => [l.personalization, l.unitPriceCents])).toEqual([["Alex", 3510], ["Sam", 4010]]);
 await database.client.merchandiseStyle.update({ where: { id: style.id }, data: { personalizationPriceCents: 0 } });
 expect((await service.submitOrder(member, { ...input(), lines: [lines[0]] }, randomUUID())).lines[0].unitPriceCents).toBe(2510);
});
