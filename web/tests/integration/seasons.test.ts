import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { testDatabase, seedCatalog, lineData, productPhotos } from "../fixtures/database";
import { createSeasonService, isOrderingOpen, seasonStatus } from "../../src/features/seasons/service";
import type { RequestContext, SeasonView } from "../../src/domain/types";
const ctx: RequestContext = { actor: { role: "admin", sessionId: randomUUID() }, now: new Date("2026-10-14T12:00:00Z") };
const input = { name: "Next season", opensOn: "2027-03-01", closesOn: "2027-03-31", announcement: "Rehearsal pickup", copyFromSeasonId: null, reuseArtwork: false };
let database: Awaited<ReturnType<typeof testDatabase>>;
let service: ReturnType<typeof createSeasonService>;
beforeEach(async () => { database = await testDatabase(); service = createSeasonService(database.client); });
afterEach(async () => { await database.close(); });
async function ready() {
  const c = await seedCatalog(database.client);
  const asset = await database.client.asset.create({ data: { mime: "image/png", width: 400, height: 400, byteSize: 1024, storageKey: randomUUID(), sha256: "a".repeat(64) } });
  const artwork = await database.client.artwork.create({ data: { name: "Logo", assetId: asset.id } });
  await database.client.design.update({ where: { id: c.design.id }, data: { frontArtworkId: artwork.id, backArtworkId: artwork.id } });
  await productPhotos(database.client, c.style.id, ["front", "back"], asset.id);
  return { ...c, asset, artwork };
}
describe("season ordering clock", () => {
  const season: SeasonView = { id: randomUUID(), name: "Fall", opensOn: "2026-11-01", closesOn: "2026-11-01", announcement: "", lifecycle: "PUBLISHED", version: 1 };
  it("uses inclusive LA dates across the fall DST transition", () => {
    expect(isOrderingOpen(season, new Date("2026-11-01T06:59:59Z"))).toBe(false);
    expect(isOrderingOpen(season, new Date("2026-11-01T07:00:00Z"))).toBe(true);
    expect(isOrderingOpen(season, new Date("2026-11-02T07:59:59Z"))).toBe(true);
    expect(isOrderingOpen(season, new Date("2026-11-02T08:00:00Z"))).toBe(false);
  });
  it("uses the spring DST midnight and never opens drafts or archives", () => {
    const spring = { ...season, opensOn: "2027-03-14", closesOn: "2027-03-14" };
    expect(isOrderingOpen(spring, new Date("2027-03-14T07:59:59Z"))).toBe(false);
    expect(isOrderingOpen(spring, new Date("2027-03-14T08:00:00Z"))).toBe(true);
    expect(isOrderingOpen(spring, new Date("2027-03-15T07:00:00Z"))).toBe(false);
    expect(seasonStatus({ ...spring, lifecycle: "DRAFT" }, ctx.now)).toBe("Draft");
    expect(isOrderingOpen({ ...season, lifecycle: "ARCHIVED" }, new Date("2026-11-01T12:00:00Z"))).toBe(false);
  });
});
describe("season mutations", () => {
  it("creates an empty draft, validates input and requires admin", async () => {
    const s = await service.createSeason(ctx, input);
    expect(s.lifecycle).toBe("DRAFT");
    expect(await database.client.merchandiseStyle.count({ where: { seasonId: s.id } })).toBe(0);
    await expect(service.createSeason(ctx, { ...input, closesOn: "2027-02-30" })).rejects.toMatchObject({ status: 422 });
    await expect(service.createSeason(ctx, { ...input, closesOn: "2027-02-01" })).rejects.toMatchObject({ status: 422 });
    await expect(service.createSeason({ ...ctx, actor: { ...ctx.actor, role: "member" } }, input)).rejects.toMatchObject({ status: 403 });
  });
  it("refuses an empty catalog and reports every design missing front artwork", async () => {
    const s = await service.createSeason(ctx, input);
    await expect(service.publishSeason(ctx, s.id, 1)).rejects.toMatchObject({ status: 422 });
    const c = await seedCatalog(database.client);
    const extra = await database.client.design.create({ data: { styleId: c.style.id, name: "Encore", normalizedName: "encore", position: 1 } });
    await expect(service.publishSeason(ctx, c.season.id, 1)).rejects.toMatchObject({ fields: expect.objectContaining({ [`${c.design.id}.front`]: expect.any(String), [`${extra.id}.front`]: expect.any(String) }) });
  });
  it("JPEG artwork blocks publishing", async () => {
    const c = await ready();
    await database.client.asset.update({ where: { id: c.asset.id }, data: { mime: "image/jpeg" } });
    await expect(service.publishSeason(ctx, c.season.id, 1)).rejects.toMatchObject({ status: 422 });
    await database.client.asset.update({ where: { id: c.asset.id }, data: { mime: "image/png" } });
    expect(await service.publishSeason(ctx, c.season.id, 1)).toMatchObject({ lifecycle: "PUBLISHED", version: 2 });
  });
  it("blocks overlapping published dates including a shared day, allows drafts, and checks published edits", async () => {
    const c = await ready();
    await service.publishSeason(ctx, c.season.id, 1);
    const s = await service.createSeason(ctx, { ...input, opensOn: "2026-10-31", closesOn: "2026-11-30", copyFromSeasonId: c.season.id, reuseArtwork: true });
    await expect(service.publishSeason(ctx, s.id, 1)).rejects.toMatchObject({ code: "SEASON_OVERLAP" });
    const changed = await service.updateSeason(ctx, s.id, 1, { name: s.name, opensOn: "2026-11-01", closesOn: "2026-11-30", announcement: "" });
    await service.publishSeason(ctx, changed.id, changed.version);
    await expect(service.updateSeason(ctx, c.season.id, 2, { ...c.season, closesOn: "2026-11-01" })).rejects.toMatchObject({ status: 422 });
    await expect(service.updateSeason(ctx, c.season.id, 2, { name: c.season.name, opensOn: "2026-10-01", closesOn: "2026-11-01", announcement: "" })).rejects.toMatchObject({ code: "SEASON_OVERLAP" });
  });
  it("serializes competing publications and rejects stale settings", async () => {
    const c = await ready();
    const other = await service.createSeason(ctx, { ...input, opensOn: c.season.opensOn, closesOn: c.season.closesOn, copyFromSeasonId: c.season.id, reuseArtwork: true });
    const results = await Promise.allSettled([service.publishSeason(ctx, c.season.id, 1), service.publishSeason(ctx, other.id, 1)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await database.client.season.count({ where: { lifecycle: "PUBLISHED" } })).toBe(1);
    await expect(service.updateSeason(ctx, other.id, 99, { name: "Stale", opensOn: input.opensOn, closesOn: input.closesOn, announcement: "" })).rejects.toMatchObject({ code: "STALE_VERSION" });
  });
  it("copies definitions/photos/designs with new IDs, no artwork by default; explicit reuse keeps gallery artwork and maps placements without orders", async () => {
    const c = await ready();
    await database.client.merchandiseStyle.update({ where: { id: c.style.id }, data: { manufacturerUrl: "https://example.com/tee", productCode: "G500" } });
    await database.client.blankPhoto.create({ data: { styleId: c.style.id, colorId: c.color.id, scopeKey: c.color.id, side: "back", assetId: c.asset.id } });
    await database.client.placement.create({ data: { styleId: c.style.id, designId: c.design.id, colorId: c.color.id, scopeKey: c.color.id, side: "back", x: 50, y: 40, width: 30, rotation: 5 } });
    await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Test", code: "ABC123", lines: { create: lineData(c) } } });
    for (const reuseArtwork of [false, true]) {
      const copy = await service.createSeason(ctx, { ...input, copyFromSeasonId: c.season.id, reuseArtwork });
      const style = await database.client.merchandiseStyle.findFirstOrThrow({ where: { seasonId: copy.id }, include: { colors: true, sizes: true, blankPhotos: true, placements: true, designs: true } });
      expect(style.id).not.toBe(c.style.id);
      expect(style).toMatchObject({ name: c.style.name, manufacturerUrl: "https://example.com/tee", productCode: "G500", unitPriceCents: 2510, cut: "classic" });
      expect(style.colors[0].id).not.toBe(c.color.id);
      expect(style.sizes[0].id).not.toBe(c.size.id);
      expect(style.blankPhotos.find(p => p.colorId !== null)).toMatchObject({ assetId: c.asset.id, colorId: style.colors[0].id, scopeKey: style.colors[0].id });
      expect(style.designs).toMatchObject([{ name: "Season artwork", frontArtworkId: reuseArtwork ? c.artwork.id : null }]);
      expect(style.designs[0].id).not.toBe(c.design.id);
      expect(style.placements).toHaveLength(reuseArtwork ? 1 : 0);
      if (reuseArtwork) expect(style.placements[0]).toMatchObject({ colorId: style.colors[0].id, scopeKey: style.colors[0].id, designId: style.designs[0].id, rotation: 5 });
      expect(await database.client.order.count({ where: { seasonId: copy.id } })).toBe(0);
    }
  });
  it("protects cancelled-order references and the last season; safely removes a copied season and picks open published", async () => {
    const c = await ready();
    await expect(service.deleteSeason(ctx, c.season.id, 1)).rejects.toMatchObject({ code: "LAST_SEASON" });
    await service.publishSeason(ctx, c.season.id, 1);
    const copy = await service.createSeason(ctx, { ...input, copyFromSeasonId: c.season.id, reuseArtwork: true });
    await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Cancelled", code: "ABC123", cancelled: true, lines: { create: lineData(c) } } });
    await expect(service.deleteSeason(ctx, c.season.id, 2)).rejects.toMatchObject({ code: "SEASON_HAS_ORDERS" });
    expect(await service.deleteSeason(ctx, copy.id, 1)).toEqual({ selectedSeasonId: c.season.id, deletedOrderCount: 0 });
    expect(await database.client.merchandiseStyle.count({ where: { seasonId: copy.id } })).toBe(0);
    expect(await database.client.asset.count()).toBe(1);
    expect(await database.client.orderLine.count()).toBe(1);
  });
  it("force deletes a season whose orders are all complete or cancelled, after the typed name matches", async () => {
    const c = await ready();
    const other = await service.createSeason(ctx, { ...input, name: "Keep me" });
    const session = await database.client.session.create({ data: { tokenHash: randomUUID(), csrfTokenHash: "a".repeat(64), role: "member", expiresAt: new Date("2030-01-01") } });
    const cancelled = await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Cancelled", code: "ABC123", cancelled: true, lines: { create: lineData(c) } } });
    const open = await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Open", code: "ABC124", lines: { create: lineData(c) } } });
    await database.client.idempotencyRecord.create({ data: { sessionId: session.id, key: "k", requestHash: "h", responseJson: "{}", responseStatus: 200, orderId: cancelled.id, expiresAt: new Date("2030-01-01") } });
    expect((await service.listSeasons(ctx)).find(s => s.id === c.season.id)).toMatchObject({ orderCount: 2, openOrderCount: 1, activeOrderCount: 1 });
    await expect(service.deleteSeason(ctx, c.season.id, 1)).rejects.toMatchObject({ code: "SEASON_HAS_ORDERS" });
    await expect(service.deleteSeason(ctx, c.season.id, 1, { force: true, confirmName: "Test season" })).rejects.toMatchObject({ code: "SEASON_HAS_OPEN_ORDERS" });
    await database.client.order.update({ where: { id: open.id }, data: { progress: "DELIVERED_UNPAID" } });
    await expect(service.deleteSeason(ctx, c.season.id, 1, { force: true, confirmName: "Test season" })).rejects.toMatchObject({ code: "SEASON_HAS_OPEN_ORDERS" });
    await database.client.order.update({ where: { id: open.id }, data: { progress: "COMPLETE" } });
    await expect(service.deleteSeason(ctx, c.season.id, 1, { force: true, confirmName: "test season" })).rejects.toMatchObject({ code: "CONFIRMATION_MISMATCH" });
    await expect(service.deleteSeason(ctx, c.season.id, 1, { force: true })).rejects.toMatchObject({ code: "CONFIRMATION_MISMATCH" });
    expect(await service.deleteSeason(ctx, c.season.id, 1, { force: true, confirmName: " Test season " })).toEqual({ selectedSeasonId: other.id, deletedOrderCount: 2 });
    expect(await database.client.season.count({ where: { id: c.season.id } })).toBe(0);
    expect([await database.client.order.count(), await database.client.orderLine.count(), await database.client.idempotencyRecord.count(), await database.client.merchandiseStyle.count({ where: { seasonId: c.season.id } })]).toEqual([0, 0, 0, 0]);
    expect(await database.client.asset.count()).toBe(1);
    await expect(service.deleteSeason({ ...ctx, actor: { ...ctx.actor, role: "member" } }, other.id, 1, { force: true, confirmName: "Keep me" })).rejects.toMatchObject({ status: 403 });
  });
});

it("needs a front product photo for every color, and a back photo only when a design has back artwork", async () => {
 const c = await seedCatalog(database.client);
 const artwork = await database.client.artwork.create({ data: { name: "Logo", assetId: (await database.client.asset.create({ data: { mime: "image/png", width: 40, height: 40, byteSize: 10, storageKey: randomUUID(), sha256: "c".repeat(64) } })).id } });
 await database.client.design.update({ where: { id: c.design.id }, data: { frontArtworkId: artwork.id, backArtworkId: artwork.id } });
 const gold = await database.client.styleColor.create({ data: { styleId: c.style.id, name: "Gold", normalizedName: "gold", hex: "#E0A526", position: 1 } });
 await expect(service.publishSeason(ctx, c.season.id, 1)).rejects.toMatchObject({ fields: { [`${c.color.id}.frontPhoto`]: "Classic Tee, Blue: upload a front product photo.", [`${gold.id}.frontPhoto`]: "Classic Tee, Gold: upload a front product photo.", [`${gold.id}.backPhoto`]: "Classic Tee, Gold: upload a back product photo." } });
 // A photo for one color does not cover another; a shared photo covers every color.
 const asset = await database.client.asset.create({ data: { mime: "image/jpeg", width: 40, height: 40, byteSize: 10, storageKey: randomUUID(), sha256: "d".repeat(64) } });
 await database.client.blankPhoto.create({ data: { styleId: c.style.id, colorId: c.color.id, scopeKey: c.color.id, side: "front", assetId: asset.id } });
 await expect(service.publishSeason(ctx, c.season.id, 1)).rejects.toMatchObject({ fields: expect.not.objectContaining({ [`${c.color.id}.frontPhoto`]: expect.any(String) }) });
 await database.client.blankPhoto.create({ data: { styleId: c.style.id, colorId: null, scopeKey: "all", side: "front", assetId: asset.id } });
 await database.client.design.update({ where: { id: c.design.id }, data: { backArtworkId: null } });
 expect(await service.publishSeason(ctx, c.season.id, 1)).toMatchObject({ lifecycle: "PUBLISHED" });
});
it("publishes with front artwork and no back artwork", async () => {
 const c = await ready();
 await database.client.design.update({ where: { id: c.design.id }, data: { backArtworkId: null } });
 expect(await service.publishSeason(ctx, c.season.id, 1)).toMatchObject({ lifecycle: "PUBLISHED" });
});
