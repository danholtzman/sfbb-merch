import { beforeEach, afterEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { testDatabase, seedCatalog, lineData, productPhotos } from "../fixtures/database";
import { createCatalogService } from "../../src/features/catalog/service";
import { createSeasonService } from "../../src/features/seasons/service";
import { createSeasonDesignService } from "../../src/features/catalog/season-designs";
import { createMemberData } from "../../src/features/orders/member-data";
import { createReportService } from "../../src/features/reports/service";
import type { RequestContext } from "../../src/domain/types";
const ctx: RequestContext = { actor: { role: "admin", sessionId: randomUUID() }, now: new Date("2026-10-14T12:00:00Z") };
let database: Awaited<ReturnType<typeof testDatabase>>, catalog: ReturnType<typeof createCatalogService>, seasons: ReturnType<typeof createSeasonService>;
beforeEach(async () => { database = await testDatabase(); catalog = createCatalogService(database.client); seasons = createSeasonService(database.client); });
afterEach(async () => { await database.close(); });
const bottle = { name: "Water bottle", description: "Steel", unitPriceCents: 1800, colors: [{ name: "Blue", hex: "#1349DF" }], sizes: ["20 oz"], everySeason: true };
const newSeason = (name: string, opensOn: string, closesOn: string) => seasons.createSeason(ctx, { name, opensOn, closesOn, announcement: "", copyFromSeasonId: null, reuseArtwork: false });
const ids = async (seasonId: string) => (await catalog.getCatalog(ctx, seasonId)).styles.map(s => s.name);

it("offers an every-season item in the season it was added in, every draft season and each new season", async () => {
  const c = await seedCatalog(database.client);
  const published = await database.client.season.create({ data: { name: "Published", opensOn: "2026-06-01", closesOn: "2026-06-30", lifecycle: "PUBLISHED" } });
  const item = await catalog.createStyle(ctx, c.season.id, bottle);
  expect(item).toMatchObject({ seasonId: null, everySeason: true });
  expect(item.offeredSeasonIds).toEqual([c.season.id]);
  // The published season wasn't a draft, so it doesn't offer it, but its admins still see it listed.
  expect(await ids(published.id)).toEqual(["Water bottle"]);
  expect((await catalog.getCatalog(ctx, published.id)).styles[0].offeredSeasonIds).not.toContain(published.id);
  const later = await newSeason("Spring", "2027-03-01", "2027-03-31");
  const after = (await catalog.getCatalog(ctx, later.id)).styles;
  expect(after.map(s => s.name)).toEqual(["Water bottle"]);
  expect(after[0].offeredSeasonIds.sort()).toEqual([c.season.id, later.id].sort());
  // The season's own items come first; counts include every-season items the season offers.
  expect(await ids(c.season.id)).toEqual(["Classic Tee", "Water bottle"]);
  const counts = new Map((await seasons.listSeasons(ctx)).map(s => [s.id, s.styleCount]));
  expect([counts.get(c.season.id), counts.get(published.id), counts.get(later.id)]).toEqual([2, 0, 1]);
});

it("skips an every-season item in one season: hidden from the shop, kept in readiness rules, offered again later", async () => {
  const c = await seedCatalog(database.client); await productPhotos(database.client, c.style.id);
  await database.client.design.update({ where: { id: c.design.id }, data: { frontArtwork: { create: { name: "Front", asset: { create: { mime: "image/png", width: 30, height: 40, byteSize: 100, storageKey: `${randomUUID()}.png`, sha256: "a".repeat(64) } } } } } });
  let item = await catalog.createStyle(ctx, c.season.id, { ...bottle, typeId: (await database.client.merchType.create({ data: { name: "Bottle", normalizedName: "bottle", supportsArtwork: false } })).id });
  await productPhotos(database.client, item.id, ["front"]);
  item = await catalog.getStyle(ctx, item.id);
  await seasons.publishSeason(ctx, c.season.id, (await database.client.season.findUniqueOrThrow({ where: { id: c.season.id } })).version);
  const shop = () => createMemberData(database.client).shop({ ...ctx, actor: { ...ctx.actor, role: "member" } });
  expect((await shop()).styles.map(s => [s.name, s.everySeason])).toEqual([["Classic Tee", false], ["Water bottle", true]]);
  item = await catalog.setSeasonOffered(ctx, item.id, item.version, c.season.id, false);
  expect(item.offeredSeasonIds).toEqual([]);
  expect((await shop()).styles.map(s => s.name)).toEqual(["Classic Tee"]);
  // Skipped items stay listed for admins so they can be offered again.
  expect(await ids(c.season.id)).toEqual(["Classic Tee", "Water bottle"]);
  item = await catalog.setSeasonOffered(ctx, item.id, item.version, c.season.id, true);
  expect((await shop()).styles.map(s => s.name)).toEqual(["Classic Tee", "Water bottle"]);
  // A published season keeps at least one item.
  await database.client.merchandiseStyle.delete({ where: { id: c.style.id } });
  await expect(catalog.setSeasonOffered(ctx, item.id, item.version, c.season.id, false)).rejects.toMatchObject({ code: "LAST_PUBLISHED_STYLE" });
  // A season item can't be skipped; it belongs to one season.
  const tee = await catalog.createStyle(ctx, c.season.id, { ...bottle, everySeason: false, name: "Tee 2", typeId: item.typeId });
  await expect(catalog.setSeasonOffered(ctx, tee.id, tee.version, c.season.id, false)).rejects.toMatchObject({ status: 422 });
});

it("shares edits across seasons and checks every published season that offers it", async () => {
  const c = await seedCatalog(database.client);
  const item = await catalog.createStyle(ctx, c.season.id, bottle);
  const other = await newSeason("Spring", "2027-03-01", "2027-03-31");
  const before = await database.client.season.findUniqueOrThrow({ where: { id: other.id } });
  const priced = await catalog.updateStylePrice(ctx, item.id, item.version, 2000);
  expect((await catalog.getCatalog(ctx, other.id)).styles[0].unitPriceCents).toBe(2000);
  // Both seasons' versions move, so open bags in either are checked again.
  expect((await database.client.season.findUniqueOrThrow({ where: { id: other.id } })).version).toBe(before.version + 1);
  // Removing the front photo is refused while a published season offers it.
  await productPhotos(database.client, item.id, ["front"]);
  await database.client.season.update({ where: { id: other.id }, data: { lifecycle: "PUBLISHED" } });
  const current = await catalog.getStyle(ctx, item.id);
  await expect(catalog.removeBlankPhoto(ctx, item.id, current.version, null, "front")).rejects.toMatchObject({ code: "PHOTO_REQUIRED" });
  expect(priced.version).toBeLessThan(current.version + 1);
});

it("turns every season on and off, keeping orders from other seasons safe", async () => {
  const c = await seedCatalog(database.client);
  const other = await newSeason("Spring", "2027-03-01", "2027-03-31");
  let tee = await catalog.getStyle(ctx, c.style.id);
  tee = await catalog.setEverySeason(ctx, tee.id, tee.version, true, c.season.id);
  expect(tee).toMatchObject({ seasonId: null, everySeason: true });
  expect(tee.offeredSeasonIds.sort()).toEqual([c.season.id, other.id].sort());
  // An order in another season keeps it every-season.
  await database.client.order.create({ data: { code: "ABC234", seasonId: other.id, fullName: "Pat", lines: { create: [lineData(c)] } } });
  await expect(catalog.setEverySeason(ctx, tee.id, tee.version, false, c.season.id)).rejects.toMatchObject({ code: "STYLE_IN_USE" });
  // Turned off from the season with its orders, it belongs to that season only.
  tee = await catalog.setEverySeason(ctx, tee.id, tee.version, false, other.id);
  expect(tee).toMatchObject({ seasonId: other.id, everySeason: false, offeredSeasonIds: [] });
  expect(await ids(c.season.id)).toEqual([]);
  // The manufacturer report still finds its product code from the order's lines.
  await database.client.merchandiseStyle.update({ where: { id: tee.id }, data: { productCode: "BTL-20" } });
  const session = await database.client.session.create({ data: { role: "admin", tokenHash: randomUUID(), csrfTokenHash: "a".repeat(64), expiresAt: new Date("2030-01-01") } });
  const report = await createReportService(database.client, () => ctx.now).export({ ...ctx, actor: { role: "admin", sessionId: session.id } }, other.id, "manufacturer-order");
  expect(Buffer.from(report.bytes).toString("utf8")).toContain("BTL-20");
});

it("lets every-season items offer only all-seasons designs", async () => {
  const c = await seedCatalog(database.client);
  const designs = createSeasonDesignService(database.client);
  const art = await database.client.artwork.create({ data: { name: "Crest", asset: { create: { mime: "image/png", width: 30, height: 40, byteSize: 100, storageKey: `${randomUUID()}.png`, sha256: "a".repeat(64) } } } });
  let snapshot = await designs.create(ctx, c.season.id, { name: "Crest", frontArtworkId: art.id, backArtworkId: null });
  const crest = snapshot.designs[0];
  const item = await catalog.createStyle(ctx, c.season.id, bottle);
  await expect(catalog.setSeasonDesignOffered(ctx, item.id, crest.id, true)).rejects.toMatchObject({ code: "INVALID_DESIGN" });
  await expect(catalog.createStyle(ctx, c.season.id, { ...bottle, name: "Bottle 2", seasonDesignIds: [crest.id] })).rejects.toMatchObject({ code: "INVALID_DESIGN" });
  // Once the design is for all seasons, the item can offer it, and then it must stay all-seasons.
  snapshot = await designs.update(ctx, crest.id, crest.version, { name: "Crest", frontArtworkId: art.id, backArtworkId: null, allSeasons: true, seasonId: c.season.id });
  await catalog.setSeasonDesignOffered(ctx, item.id, crest.id, true);
  snapshot = await designs.list(ctx, c.season.id);
  expect(snapshot.items.find(i => i.id === item.id)).toMatchObject({ everySeason: true });
  expect(snapshot.designs[0].offeredIn).toEqual([{ seasonId: c.season.id, name: c.season.name, items: 1 }]);
  await expect(designs.update(ctx, crest.id, snapshot.designs[0].version, { name: "Crest", frontArtworkId: art.id, backArtworkId: null, allSeasons: false, seasonId: c.season.id })).rejects.toMatchObject({ code: "INVALID_DESIGN" });
  // An item offering a one-season design can't become every-season.
  const one = (await designs.create(ctx, c.season.id, { name: "Fog", frontArtworkId: art.id, backArtworkId: null, offerOnAll: false })).designs.find(d => d.name === "Fog")!;
  let tee = await catalog.setSeasonDesignOffered(ctx, c.style.id, one.id, true);
  await expect(catalog.setEverySeason(ctx, tee.id, tee.version, true, c.season.id)).rejects.toMatchObject({ code: "INVALID_DESIGN" });
  tee = await catalog.getStyle(ctx, tee.id);
  expect(tee.everySeason).toBe(false);
});

it("survives deleting a season and deletes cleanly when unused", async () => {
  const c = await seedCatalog(database.client);
  const other = await newSeason("Spring", "2027-03-01", "2027-03-31");
  const item = await catalog.createStyle(ctx, c.season.id, bottle);
  await seasons.deleteSeason(ctx, other.id, (await database.client.season.findUniqueOrThrow({ where: { id: other.id } })).version);
  const after = await catalog.getStyle(ctx, item.id);
  expect(after.offeredSeasonIds).toEqual([c.season.id]);
  await catalog.deleteStyle(ctx, item.id, after.version);
  expect(await database.client.styleSeason.count()).toBe(0);
});
