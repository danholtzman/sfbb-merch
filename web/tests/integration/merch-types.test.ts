import { afterEach, beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import SQLite from "better-sqlite3";
import { testDatabase, seedCatalog } from "../fixtures/database";
import { createMerchTypeService } from "../../src/features/merch-types/service";
import { createCatalogService } from "../../src/features/catalog/service";
import { createSeasonService } from "../../src/features/seasons/service";
import { DEFAULT_MERCH_TYPE_ID } from "../../src/features/merch-types/personalization";
import type { RequestContext } from "../../src/domain/types";
const ctx: RequestContext = { actor: { role: "admin", sessionId: randomUUID() }, now: new Date("2026-10-14T12:00:00Z") };
const member: RequestContext = { ...ctx, actor: { ...ctx.actor, role: "member" } };
const pajamas = { name: "  Pajamas ", personalizable: true, personalizationLabel: " Name to add ", personalizationMaxLength: 12, personalizationRequired: false };
let database: Awaited<ReturnType<typeof testDatabase>>;
let service: ReturnType<typeof createMerchTypeService>;
beforeEach(async () => { database = await testDatabase(); service = createMerchTypeService(database.client); });
afterEach(async () => { await database.close(); });

it("starts with the T-shirt type and lets admins add, rename and reconfigure types", async () => {
  expect(await service.listTypes(ctx)).toMatchObject([{ id: DEFAULT_MERCH_TYPE_ID, name: "T-shirt", personalizable: false, styleCount: 0 }]);
  const created = await service.createType(ctx, pajamas);
  expect(created).toMatchObject({ name: "Pajamas", personalizable: true, personalizationLabel: "Name to add", personalizationMaxLength: 12, personalizationRequired: false, position: 1, version: 1 });
  await expect(service.createType(ctx, { ...pajamas, name: "PAJAMAS" })).rejects.toMatchObject({ code: "DUPLICATE_TYPE" });
  for (const bad of [{ ...pajamas, name: " " }, { ...pajamas, personalizationMaxLength: 0 }, { ...pajamas, personalizationMaxLength: 201 }, { ...pajamas, extra: true }]) await expect(service.createType(ctx, bad)).rejects.toMatchObject({ status: 422 });
  const updated = await service.updateType(ctx, created.id, 1, { name: "Sleepwear", personalizable: false, personalizationLabel: "Ignored", personalizationMaxLength: 50, personalizationRequired: true });
  expect(updated).toMatchObject({ name: "Sleepwear", personalizable: false, personalizationLabel: "", personalizationMaxLength: 30, personalizationRequired: false, version: 2 });
  await expect(service.updateType(ctx, created.id, 1, pajamas)).rejects.toMatchObject({ status: 409 });
  await expect(service.listTypes(member)).rejects.toMatchObject({ status: 403 });
  await expect(service.createType(member, pajamas)).rejects.toMatchObject({ status: 403 });
});

it("protects types in use and the last type, and bumps catalogs that use an edited type", async () => {
  const c = await seedCatalog(database.client);
  const type = await service.createType(ctx, pajamas);
  const catalog = createCatalogService(database.client);
  const style = await catalog.createStyle(ctx, c.season.id, { name: "PJ set", description: "", unitPriceCents: 3000, cut: "plain", typeId: type.id, colors: [{ name: "Navy", hex: "#001122" }], sizes: ["M"] });
  expect(style).toMatchObject({ typeId: type.id, typeName: "Pajamas", cut: "plain", personalization: { label: "Name to add", maxLength: 12, required: false } });
  await expect(catalog.createStyle(ctx, c.season.id, { name: "Bad", description: "", unitPriceCents: 1, cut: "classic", typeId: randomUUID(), colors: [{ name: "Navy", hex: "#001122" }], sizes: ["M"] })).rejects.toMatchObject({ code: "INVALID_TYPE" });
  const before = (await database.client.season.findUniqueOrThrow({ where: { id: c.season.id } })).version;
  await service.updateType(ctx, type.id, 1, { ...pajamas, personalizationRequired: true });
  expect((await database.client.season.findUniqueOrThrow({ where: { id: c.season.id } })).version).toBe(before + 1);
  await expect(service.deleteType(ctx, type.id, 2)).rejects.toMatchObject({ code: "TYPE_IN_USE" });
  const moved = await catalog.updateStyleDetails(ctx, style.id, style.version, { description: "", manufacturerUrl: "", typeId: DEFAULT_MERCH_TYPE_ID });
  expect(moved).toMatchObject({ typeName: "T-shirt", personalization: null });
  await service.deleteType(ctx, type.id, 2);
  await database.client.merchandiseStyle.deleteMany();
  await expect(service.deleteType(ctx, DEFAULT_MERCH_TYPE_ID, 1)).rejects.toMatchObject({ code: "LAST_TYPE" });
});

it("copies each style's type into a new season", async () => {
  const c = await seedCatalog(database.client);
  const type = await service.createType(ctx, pajamas);
  await database.client.merchandiseStyle.update({ where: { id: c.style.id }, data: { typeId: type.id } });
  const copy = await createSeasonService(database.client).createSeason(ctx, { name: "Copy", opensOn: "2027-01-01", closesOn: "2027-01-31", announcement: "", copyFromSeasonId: c.season.id, reuseArtwork: false });
  expect(await database.client.merchandiseStyle.findFirstOrThrow({ where: { seasonId: copy.id } })).toMatchObject({ typeId: type.id });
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
