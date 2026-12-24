import { afterEach, beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import SQLite from "better-sqlite3";
import { testDatabase, seedCatalog, productPhotos } from "../fixtures/database";
import { createMerchTypeService } from "../../src/features/merch-types/service";
import { createCatalogService } from "../../src/features/catalog/service";
import { createSeasonService } from "../../src/features/seasons/service";
import { DEFAULT_MERCH_TYPE_ID } from "../../src/features/merch-types/personalization";
import { createMemberData } from "../../src/features/orders/member-data";
import type { RequestContext } from "../../src/domain/types";
const ctx: RequestContext = { actor: { role: "admin", sessionId: randomUUID() }, now: new Date("2026-10-14T12:00:00Z") };
const member: RequestContext = { ...ctx, actor: { ...ctx.actor, role: "member" } };
const bottle = { name: "  Water bottle ", supportsArtwork: false };
const pjs = { name: "PJ set", description: "", unitPriceCents: 3000, cut: "plain" as const, colors: [{ name: "Navy", hex: "#001122" }], sizes: ["M"] };
let database: Awaited<ReturnType<typeof testDatabase>>;
let service: ReturnType<typeof createMerchTypeService>;
beforeEach(async () => { database = await testDatabase(); service = createMerchTypeService(database.client); });
afterEach(async () => { await database.close(); });

it("starts with the T-shirt type and lets admins add, rename and change artwork support", async () => {
  expect(await service.listTypes(ctx)).toMatchObject([{ id: DEFAULT_MERCH_TYPE_ID, name: "T-shirt", supportsArtwork: true, styleCount: 0 }]);
  const created = await service.createType(ctx, bottle);
  expect(created).toMatchObject({ name: "Water bottle", supportsArtwork: false, position: 1, version: 1 });
  expect(await service.createType(ctx, { name: "Hoodie" })).toMatchObject({ supportsArtwork: true });
  await expect(service.createType(ctx, { ...bottle, name: "WATER  BOTTLE" })).rejects.toMatchObject({ code: "DUPLICATE_TYPE" });
  for (const bad of [{ ...bottle, name: " " }, { ...bottle, personalizable: true }, { ...bottle, supportsArtwork: "no" }]) await expect(service.createType(ctx, bad)).rejects.toMatchObject({ status: 422 });
  const updated = await service.updateType(ctx, created.id, 1, { name: "Bottle", supportsArtwork: true });
  expect(updated).toMatchObject({ name: "Bottle", supportsArtwork: true, version: 2 });
  await expect(service.updateType(ctx, created.id, 1, bottle)).rejects.toMatchObject({ status: 409 });
  await expect(service.listTypes(member)).rejects.toMatchObject({ status: 403 });
  await expect(service.createType(member, bottle)).rejects.toMatchObject({ status: 403 });
});

it("protects types in use, locks their artwork setting, and keeps the last type", async () => {
  const c = await seedCatalog(database.client);
  const type = await service.createType(ctx, { name: "Pajamas" });
  const catalog = createCatalogService(database.client);
  const style = await catalog.createStyle(ctx, c.season.id, { ...pjs, typeId: type.id });
  expect(style).toMatchObject({ typeId: type.id, typeName: "Pajamas", supportsArtwork: true, cut: "plain", personalization: null, designs: [{ name: "Main design" }] });
  await expect(catalog.createStyle(ctx, c.season.id, { ...pjs, name: "Bad", typeId: randomUUID() })).rejects.toMatchObject({ code: "INVALID_TYPE" });
  const before = (await database.client.season.findUniqueOrThrow({ where: { id: c.season.id } })).version;
  await service.updateType(ctx, type.id, 1, { name: "Sleepwear", supportsArtwork: true });
  expect((await database.client.season.findUniqueOrThrow({ where: { id: c.season.id } })).version).toBe(before + 1);
  await expect(service.updateType(ctx, type.id, 2, { name: "Sleepwear", supportsArtwork: false })).rejects.toMatchObject({ code: "TYPE_IN_USE" });
  await expect(service.deleteType(ctx, type.id, 2)).rejects.toMatchObject({ code: "TYPE_IN_USE" });
  const moved = await catalog.updateStyleDetails(ctx, style.id, style.version, { description: "", manufacturerUrl: "", typeId: DEFAULT_MERCH_TYPE_ID });
  expect(moved).toMatchObject({ typeName: "T-shirt" });
  await service.deleteType(ctx, type.id, 2);
  await database.client.merchandiseStyle.deleteMany();
  await expect(service.deleteType(ctx, DEFAULT_MERCH_TYPE_ID, 1)).rejects.toMatchObject({ code: "LAST_TYPE" });
});

it("adds merchandise without artwork only for types that have none, and keeps personalization per item", async () => {
  const c = await seedCatalog(database.client);
  const plain = await service.createType(ctx, bottle);
  const catalog = createCatalogService(database.client);
  await expect(catalog.createStyle(ctx, c.season.id, { ...pjs, typeId: plain.id, designs: [{ name: "Main", frontArtworkId: null, backArtworkId: null }] })).rejects.toMatchObject({ code: "INVALID_DESIGN" });
  const item = await catalog.createStyle(ctx, c.season.id, { ...pjs, name: "Bottle", typeId: plain.id, designs: [], personalizable: true, personalizationLabel: " Name ", personalizationMaxLength: 12 });
  expect(item).toMatchObject({ supportsArtwork: false, designs: [], personalization: { label: "Name", maxLength: 12, required: false } });
  await expect(catalog.createDesign(ctx, item.id, item.version, { name: "Main", frontArtworkId: null, backArtworkId: null })).rejects.toMatchObject({ code: "INVALID_DESIGN" });
  await expect(catalog.updateStyleDetails(ctx, item.id, item.version, { description: "", manufacturerUrl: "", typeId: DEFAULT_MERCH_TYPE_ID })).rejects.toMatchObject({ code: "INVALID_TYPE" });
  const off = await catalog.updateStyleDetails(ctx, item.id, item.version, { description: "", manufacturerUrl: "", personalizable: false, personalizationLabel: "Stale" });
  expect(off.personalization).toBeNull();
  expect(await database.client.merchandiseStyle.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ personalizationLabel: "", personalizationMaxLength: 30 });
  for (const personalizationMaxLength of [0, 201]) await expect(catalog.createStyle(ctx, c.season.id, { ...pjs, name: "Bad", personalizable: true, personalizationMaxLength })).rejects.toMatchObject({ status: 422 });
  // Publishing does not ask for artwork on merchandise whose type has none.
  const asset = await database.client.asset.create({ data: { mime: "image/png", width: 30, height: 40, byteSize: 100, storageKey: "front.png", sha256: "a".repeat(64) } });
  const artwork = await database.client.artwork.create({ data: { name: "Front", assetId: asset.id } });
  await database.client.design.update({ where: { id: c.design.id }, data: { frontArtworkId: artwork.id } });
  // Every design in the season needs front artwork to publish.
  for (const design of await database.client.design.findMany({ where: { frontArtworkId: null } })) await database.client.design.update({ where: { id: design.id }, data: { frontArtworkId: artwork.id } });
  // Every color needs a front product photo, including merchandise without artwork.
  for (const style of await database.client.merchandiseStyle.findMany({ where: { seasonId: c.season.id } })) await productPhotos(database.client, style.id, ["front"], asset.id);
  await expect(createSeasonService(database.client).publishSeason(ctx, c.season.id, (await database.client.season.findUniqueOrThrow({ where: { id: c.season.id } })).version)).resolves.toBeTruthy();
});

it("copies each item's type and personalization into a new season", async () => {
  const c = await seedCatalog(database.client);
  const plain = await service.createType(ctx, bottle);
  await createCatalogService(database.client).createStyle(ctx, c.season.id, { ...pjs, name: "Bottle", typeId: plain.id, designs: [], personalizable: true, personalizationLabel: "Name", personalizationMaxLength: 8, personalizationRequired: true });
  const copy = await createSeasonService(database.client).createSeason(ctx, { name: "Copy", opensOn: "2027-01-01", closesOn: "2027-01-31", announcement: "", copyFromSeasonId: c.season.id, reuseArtwork: false });
  const copied = await database.client.merchandiseStyle.findMany({ where: { seasonId: copy.id }, include: { designs: true }, orderBy: { position: "asc" } });
  expect(copied.map(s => [s.name, s.typeId, s.designs.length])).toEqual([["Classic Tee", DEFAULT_MERCH_TYPE_ID, 1], ["Bottle", plain.id, 0]]);
  expect(copied[1]).toMatchObject({ personalizable: true, personalizationLabel: "Name", personalizationMaxLength: 8, personalizationRequired: true });
});

it("moves existing styles to the T-shirt type and keeps existing order lines without personalization", () => {
  const directory = mkdtempSync(join(tmpdir(), "sfbb-type-migration-"));
  const connection = new SQLite(join(directory, "test.sqlite"));
  try {
    const migrations = resolve("prisma/migrations"), names = readdirSync(migrations).filter(n => /^\d/.test(n)).sort();
    const target = names.findIndex(n => n.endsWith("merch_types_personalization"));
    for (const name of names.slice(0, target)) connection.exec(readFileSync(join(migrations, name, "migration.sql"), "utf8"));
    connection.exec(`INSERT INTO "Season" (id, name, opensOn, closesOn, updatedAt) VALUES ('s', 'Old', '2026-01-01', '2026-01-31', CURRENT_TIMESTAMP);
      INSERT INTO "MerchandiseStyle" (id, seasonId, name, description, unitPriceCents, cut, updatedAt) VALUES ('t', 's', 'Tee', '', 2500, 'long', CURRENT_TIMESTAMP);
      INSERT INTO "StyleColor" (id, styleId, name, normalizedName, hex, position) VALUES ('c', 't', 'Blue', 'blue', '#000000', 0);`);
    for (const name of names.slice(target)) connection.exec(readFileSync(join(migrations, name, "migration.sql"), "utf8"));
    expect(connection.prepare(`SELECT typeId, cut FROM "MerchandiseStyle"`).all()).toEqual([{ typeId: DEFAULT_MERCH_TYPE_ID, cut: "long" }]);
    expect(connection.prepare(`SELECT name FROM "StyleColor"`).all()).toEqual([{ name: "Blue" }]);
    expect(connection.prepare(`PRAGMA foreign_key_check`).all()).toEqual([]);
  } finally { connection.close(); rmSync(directory, { recursive: true, force: true }); }
});

it("moves each type's personalization onto its items and keeps artwork on existing types", () => {
  const directory = mkdtempSync(join(tmpdir(), "sfbb-item-migration-"));
  const connection = new SQLite(join(directory, "test.sqlite"));
  try {
    const migrations = resolve("prisma/migrations"), names = readdirSync(migrations).filter(n => /^\d/.test(n)).sort();
    const target = names.findIndex(n => n.endsWith("item_personalization_type_artwork"));
    for (const name of names.slice(0, target)) connection.exec(readFileSync(join(migrations, name, "migration.sql"), "utf8"));
    connection.exec(`UPDATE "MerchType" SET personalizable = true, personalizationLabel = 'Name', personalizationMaxLength = 15, personalizationRequired = true;
      INSERT INTO "Season" (id, name, opensOn, closesOn, updatedAt) VALUES ('s', 'Old', '2026-01-01', '2026-01-31', CURRENT_TIMESTAMP);
      INSERT INTO "ArtworkSet" (id, seasonId, name, normalizedName, updatedAt) VALUES ('a', 's', 'Art', 'art', CURRENT_TIMESTAMP);
      INSERT INTO "MerchandiseStyle" (id, seasonId, name, description, unitPriceCents, cut, updatedAt) VALUES ('t', 's', 'Tee', '', 2500, 'long', CURRENT_TIMESTAMP);
      INSERT INTO "StyleColor" (id, styleId, name, normalizedName, hex, position) VALUES ('c', 't', 'Blue', 'blue', '#000000', 0);
      INSERT INTO "StyleSize" (id, styleId, label, normalizedLabel, position) VALUES ('z', 't', 'L', 'l', 0);
      INSERT INTO "Order" (id, seasonId, code, fullName, updatedAt) VALUES ('o', 's', 'ABC234', 'Alex', CURRENT_TIMESTAMP);
      INSERT INTO "OrderLine" (id, orderId, styleId, artworkSetId, colorId, sizeId, quantity, unitPriceCents, styleName, artworkSetName, colorName, colorHex, sizeLabel, position, personalization) VALUES ('l', 'o', 't', 'a', 'c', 'z', 1, 2500, 'Tee', 'Art', 'Blue', '#000000', 'L', 0, 'Alex');`);
    for (const name of names.slice(target)) connection.exec(readFileSync(join(migrations, name, "migration.sql"), "utf8"));
    expect(connection.prepare(`SELECT personalizable, personalizationLabel, personalizationMaxLength, personalizationRequired FROM "MerchandiseStyle"`).all()).toEqual([{ personalizable: 1, personalizationLabel: "Name", personalizationMaxLength: 15, personalizationRequired: 1 }]);
    expect(connection.prepare(`SELECT supportsArtwork FROM "MerchType"`).all()).toEqual([{ supportsArtwork: 1 }]);
    // Later migrations turn the order's artwork set into a design of its item.
    const design = connection.prepare(`SELECT id FROM "Design" WHERE styleId = 't' AND name = 'Art'`).get() as { id: string };
    expect(connection.prepare(`SELECT designId, designName, personalization FROM "OrderLine"`).all()).toEqual([{ designId: design.id, designName: "Art", personalization: "Alex" }]);
    expect(() => connection.exec(`UPDATE "OrderLine" SET designId = NULL`)).toThrow();
    expect(connection.prepare(`PRAGMA foreign_key_check`).all()).toEqual([]);
  } finally { connection.close(); rmSync(directory, { recursive: true, force: true }); }
});

it("lets types turn sizes and colors off, rename sizes and set starting sizes", async () => {
  const c = await seedCatalog(database.client);
  const catalog = createCatalogService(database.client);
  expect(await service.createType(ctx, { name: "Hoodie" })).toMatchObject({ hasSizes: true, sizeLabel: "Size", defaultSizes: ["XS", "S", "M", "L", "XL", "2XL", "3XL"], hasColors: true, multiSizeItem: null, multiColorItem: null });
  const sticker = await service.createType(ctx, { name: "Sticker", supportsArtwork: false, hasSizes: false, hasColors: false });
  expect(sticker).toMatchObject({ hasSizes: false, hasColors: false });
  // An item of a type without sizes or colors keeps exactly one of each.
  await expect(catalog.createStyle(ctx, c.season.id, { ...pjs, name: "Two sizes", typeId: sticker.id, designs: [], sizes: ["S", "M"] })).rejects.toMatchObject({ code: "INVALID_SIZE" });
  await expect(catalog.createStyle(ctx, c.season.id, { ...pjs, name: "Two colors", typeId: sticker.id, designs: [], sizes: ["One size"], colors: [{ name: "A", hex: "#000000" }, { name: "B", hex: "#FFFFFF" }] })).rejects.toMatchObject({ code: "INVALID_COLOR" });
  const logo = await catalog.createStyle(ctx, c.season.id, { ...pjs, name: "Logo sticker", typeId: sticker.id, designs: [], sizes: ["One size"], colors: [{ name: "Standard", hex: "#FFFFFF" }] });
  expect(logo).toMatchObject({ hasSizes: false, hasColors: false, sizeLabel: "Size" });
  await expect(catalog.saveStyleSizes(ctx, logo.id, logo.version, [{ label: "S", priceCents: null }, { label: "M", priceCents: null }])).rejects.toMatchObject({ code: "INVALID_SIZE" });

  // Sizes can be renamed and given starting sizes; they turn off only while each item has one.
  const bottleType = await service.createType(ctx, { ...bottle, sizeLabel: " Capacity ", defaultSizes: ["20 oz", " 32 oz ", "20 OZ", ""].filter(Boolean) });
  expect(bottleType).toMatchObject({ sizeLabel: "Capacity", defaultSizes: ["20 oz", "32 oz"] });
  await expect(service.createType(ctx, { name: "Empty", defaultSizes: [] })).rejects.toMatchObject({ status: 422 });
  const kids = await catalog.createStyle(ctx, c.season.id, { ...pjs, name: "Kids bottle", typeId: bottleType.id, designs: [], sizes: ["20 oz", "32 oz"] });
  expect(kids).toMatchObject({ sizeLabel: "Capacity", hasSizes: true });
  const listed = (await service.listTypes(ctx)).find(t => t.id === bottleType.id)!;
  expect(listed).toMatchObject({ multiSizeItem: "Kids bottle", multiColorItem: null });
  await expect(service.updateType(ctx, bottleType.id, listed.version, { ...bottle, sizeLabel: "Capacity", defaultSizes: ["20 oz"], hasSizes: false })).rejects.toMatchObject({ code: "TYPE_IN_USE" });
  const noColors = await service.updateType(ctx, bottleType.id, listed.version, { ...bottle, sizeLabel: "Capacity", defaultSizes: ["20 oz"], hasColors: false });
  expect(noColors).toMatchObject({ hasColors: false, hasSizes: true });
  // An item can't move to a type its sizes don't fit, and turning sizes back on is always allowed.
  const other = await service.createType(ctx, { ...bottle, name: "Mug", hasSizes: false });
  await expect(catalog.updateStyleDetails(ctx, kids.id, kids.version, { description: "", manufacturerUrl: "", typeId: other.id })).rejects.toMatchObject({ code: "INVALID_SIZE" });
  expect(await service.updateType(ctx, sticker.id, sticker.version, { name: "Sticker", supportsArtwork: false, hasSizes: true, hasColors: true })).toMatchObject({ hasSizes: true, hasColors: true });
});

it("reorders types and the shop shows its type tabs in that order", async () => {
  const c = await seedCatalog(database.client);
  const hoodie = await service.createType(ctx, { name: "Hoodie" }), bottleType = await service.createType(ctx, bottle);
  const catalog = createCatalogService(database.client);
  await catalog.createStyle(ctx, c.season.id, { ...pjs, name: "Zip hoodie", typeId: hoodie.id });
  await catalog.createStyle(ctx, c.season.id, { ...pjs, name: "Bottle", typeId: bottleType.id, designs: [] });
  const shopTypes = async () => (await createMemberData(database.client).shop(ctx, c.season.id)).types?.map(t => t.name);
  expect(await shopTypes()).toEqual(["T-shirt", "Hoodie", "Water bottle"]);
  const before = (await database.client.season.findUniqueOrThrow({ where: { id: c.season.id } })).version;
  const order = [bottleType.id, DEFAULT_MERCH_TYPE_ID, hoodie.id];
  const reordered = await service.reorderTypes(ctx, { typeIds: order });
  expect(reordered.map(t => [t.id, t.position])).toEqual(order.map((id, i) => [id, i]));
  expect((await service.listTypes(ctx)).map(t => t.name)).toEqual(["Water bottle", "T-shirt", "Hoodie"]);
  expect(await shopTypes()).toEqual(["Water bottle", "T-shirt", "Hoodie"]);
  // Open shop pages reload when the season version changes.
  expect((await database.client.season.findUniqueOrThrow({ where: { id: c.season.id } })).version).toBe(before + 1);
  // The list must name every type exactly once.
  for (const typeIds of [[bottleType.id, hoodie.id], [...order, randomUUID()], [bottleType.id, bottleType.id, hoodie.id]]) await expect(service.reorderTypes(ctx, { typeIds })).rejects.toMatchObject({ status: 409 });
  for (const bad of [{ typeIds: [] }, { typeIds: ["nope"] }, { typeIds: order, extra: 1 }]) await expect(service.reorderTypes(ctx, bad)).rejects.toMatchObject({ status: 422 });
  await expect(service.reorderTypes(member, { typeIds: order })).rejects.toMatchObject({ status: 403 });
});

it("gives items their type's personalization cost unless they have their own", async () => {
  const c = await seedCatalog(database.client), catalog = createCatalogService(database.client);
  const type = await service.createType(ctx, { name: "Jacket", personalizationPriceCents: 1000 });
  expect(type.personalizationPriceCents).toBe(1000);
  expect((await service.createType(ctx, { name: "Hat" })).personalizationPriceCents).toBe(0);
  for (const bad of [-1, 1.5, null]) await expect(service.createType(ctx, { name: "Bad", personalizationPriceCents: bad as number })).rejects.toMatchObject({ status: 422 });
  const jacket = { ...pjs, name: "Jacket", typeId: type.id, personalizable: true, personalizationLabel: "Name" };
  const style = await catalog.createStyle(ctx, c.season.id, jacket);
  expect(style.personalization).toMatchObject({ priceCents: 1000, ownPriceCents: null });
  const details = { description: "", manufacturerUrl: "", personalizable: true };
  const own = await catalog.updateStyleDetails(ctx, style.id, style.version, { ...details, personalizationPriceCents: 1500 });
  expect(own.personalization).toMatchObject({ priceCents: 1500, ownPriceCents: 1500 });
  const kept = await catalog.updateStyleDetails(ctx, style.id, own.version, details);
  expect(kept.personalization).toMatchObject({ priceCents: 1500 });
  const copy = await createSeasonService(database.client).createSeason(ctx, { name: "Next", opensOn: "2027-01-01", closesOn: "2027-01-31", announcement: "", copyFromSeasonId: c.season.id, reuseArtwork: false });
  expect((await catalog.getCatalog(ctx, copy.id)).styles.find(s => s.name === "Jacket")?.personalization).toMatchObject({ ownPriceCents: 1500 });
  const reset = await catalog.updateStyleDetails(ctx, style.id, kept.version, { ...details, personalizationPriceCents: null });
  expect(reset.personalization).toMatchObject({ priceCents: 1000, ownPriceCents: null });
  const off = await catalog.updateStyleDetails(ctx, style.id, reset.version, { ...details, personalizable: false, personalizationPriceCents: 500 });
  expect(off.personalization).toBeNull();
  expect(await database.client.merchandiseStyle.findUniqueOrThrow({ where: { id: style.id } })).toMatchObject({ personalizationPriceCents: null });
});

it("rechecks open bags in every season that offers an item when its type changes", async () => {
  const c = await seedCatalog(database.client), catalog = createCatalogService(database.client);
  const type = await service.createType(ctx, { name: "Bottle", supportsArtwork: false });
  await catalog.createStyle(ctx, c.season.id, { ...pjs, typeId: type.id, everySeason: true });
  const version = async () => (await database.client.season.findUniqueOrThrow({ where: { id: c.season.id } })).version;
  const before = await version();
  await service.updateType(ctx, type.id, 1, { name: "Bottle", supportsArtwork: false, personalizationPriceCents: 700 });
  expect(await version()).toBe(before + 1);
});
