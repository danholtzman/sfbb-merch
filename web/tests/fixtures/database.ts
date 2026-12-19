import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import SQLite from "better-sqlite3";
import { createDatabase } from "../../src/server/db";

export async function testDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "sfbb-test-"));
  const path = join(directory, "test.sqlite");
  const connection = new SQLite(path);
  try {
    const migrations = resolve("prisma/migrations");
    for (const name of readdirSync(migrations).filter(n => /^\d/.test(n)).sort()) {
      connection.exec(readFileSync(join(migrations, name, "migration.sql"), "utf8"));
    }
  } finally { connection.close(); }
  try {
    const client = createDatabase(`file:${path}`);
    await client.$connect();
    return { client, path, async close() { await client.$disconnect(); rmSync(directory, { recursive: true, force: true }); } };
  } catch (error) { rmSync(directory, { recursive: true, force: true }); throw error; }
}

export async function seedCatalog(client: ReturnType<typeof createDatabase>) {
  const season = await client.season.create({ data: { name: "Test season", opensOn: "2026-10-01", closesOn: "2026-10-31" } });
  const style = await client.merchandiseStyle.create({ data: { seasonId: season.id, name: "Classic Tee", description: "Cotton", unitPriceCents: 2510, cut: "classic" } });
  const color = await client.styleColor.create({ data: { styleId: style.id, name: "Blue", normalizedName: "blue", hex: "#1247ED", position: 0 } });
  const size = await client.styleSize.create({ data: { styleId: style.id, label: "L", normalizedLabel: "l", position: 0 } });
  const design = await client.design.create({ data: { styleId: style.id, name: "Season artwork", normalizedName: "season artwork" } });
  return { season, design, style, color, size };
}

export function lineData(catalog: Awaited<ReturnType<typeof seedCatalog>>) {
  return { styleId: catalog.style.id, designId: catalog.design.id, colorId: catalog.color.id,
    sizeId: catalog.size.id, quantity: 2, unitPriceCents: 2510, position: 0,
    styleName: "Classic Tee", designName: "Season artwork", colorName: "Blue", colorHex: "#1247ED", sizeLabel: "L" };
}

/** Adds a PNG to the artwork gallery (metadata only; no file on disk). */
export async function galleryArtwork(client: ReturnType<typeof createDatabase>, name = "Gallery artwork") {
  const asset = await client.asset.create({ data: { mime: "image/png", width: 30, height: 40, byteSize: 100, storageKey: `${randomUUID()}.png`, sha256: "a".repeat(64) } });
  return client.artwork.create({ data: { name, assetId: asset.id } });
}

/** Adds one product photo per side that every color of the item shares (metadata only). */
export async function productPhotos(client: ReturnType<typeof createDatabase>, styleId: string, sides: Array<"front" | "back"> = ["front", "back"], assetId?: string) {
  const id = assetId ?? (await client.asset.create({ data: { mime: "image/png", width: 30, height: 40, byteSize: 100, storageKey: `${randomUUID()}.png`, sha256: "b".repeat(64) } })).id;
  for (const side of sides) await client.blankPhoto.create({ data: { styleId, colorId: null, scopeKey: "all", side, assetId: id } });
  return id;
}
