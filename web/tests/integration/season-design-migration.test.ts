import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import SQLite from "better-sqlite3";
import { expect, it } from "vitest";

it("turns every item-only design into a season design, sharing one when the name and artwork match", () => {
  const directory = mkdtempSync(join(tmpdir(), "sfbb-season-design-migration-"));
  const connection = new SQLite(join(directory, "test.sqlite"));
  try {
    const migrations = resolve("prisma/migrations"), names = readdirSync(migrations).filter(n => /^\d/.test(n)).sort();
    const target = names.findIndex(n => n.endsWith("every_design_is_a_season_design"));
    for (const name of names.slice(0, target)) connection.exec(readFileSync(join(migrations, name, "migration.sql"), "utf8"));
    connection.exec(`
      INSERT INTO Season (id,name,opensOn,closesOn,updatedAt) VALUES ('s1','S1','2026-01-01','2026-01-31',CURRENT_TIMESTAMP),('s2','S2','2026-02-01','2026-02-28',CURRENT_TIMESTAMP);
      INSERT INTO Asset (id,mime,width,height,byteSize,storageKey,sha256) VALUES ('a1','image/png',1,1,1,'k1','h'),('a2','image/png',1,1,1,'k2','h'),('a3','image/png',1,1,1,'k3','h');
      INSERT INTO Artwork (id,name,assetId,updatedAt) VALUES ('logo','Logo','a1',CURRENT_TIMESTAMP),('fog','Fog','a2',CURRENT_TIMESTAMP),('crest','Crest','a3',CURRENT_TIMESTAMP);
      INSERT INTO MerchandiseStyle (id,seasonId,name,description,unitPriceCents,cut,updatedAt,version) VALUES ('tee','s1','Tee','',2500,'classic',CURRENT_TIMESTAMP,1),('hat','s1','Hat','',2000,'classic',CURRENT_TIMESTAMP,1),('cap','s1','Cap','',2000,'classic',CURRENT_TIMESTAMP,1),('mug','s2','Mug','',1500,'classic',CURRENT_TIMESTAMP,1);
      INSERT INTO SeasonDesign (id,seasonId,name,normalizedName,frontArtworkId,backArtworkId,position,updatedAt) VALUES ('sdfog','s1','Fog city','fog city','logo','fog',0,CURRENT_TIMESTAMP);
      INSERT INTO Design (id,styleId,name,normalizedName,frontArtworkId,backArtworkId,seasonDesignId,position,updatedAt) VALUES
        ('d1','tee','Fog city','fog city','logo','fog','sdfog',0,CURRENT_TIMESTAMP),
        ('d2','hat','Logo only','logo only','logo',NULL,NULL,0,CURRENT_TIMESTAMP),
        ('d3','cap','Logo only','logo only','logo',NULL,NULL,0,CURRENT_TIMESTAMP),
        ('d4','cap','Fog city','fog city','crest','fog',NULL,1,CURRENT_TIMESTAMP),
        ('d5','tee','Logo only','logo only','logo',NULL,NULL,1,CURRENT_TIMESTAMP),
        ('d6','mug','Logo only','logo only','crest',NULL,NULL,0,CURRENT_TIMESTAMP);
    `);
    for (const name of names.slice(target)) connection.exec(readFileSync(join(migrations, name, "migration.sql"), "utf8"));
    const rows = (sql: string) => connection.prepare(sql).all();
    // Same name and artwork share one design; a taken name with other artwork is numbered.
    expect(rows(`SELECT seasonId, name, normalizedName, frontArtworkId AS front, backArtworkId AS back FROM SeasonDesign ORDER BY seasonId, position`)).toEqual([
      { seasonId: "s1", name: "Fog city", normalizedName: "fog city", front: "logo", back: "fog" },
      { seasonId: "s1", name: "Logo only", normalizedName: "logo only", front: "logo", back: null },
      { seasonId: "s1", name: "Fog city (2)", normalizedName: "fog city (2)", front: "crest", back: "fog" },
      { seasonId: "s2", name: "Logo only", normalizedName: "logo only", front: "crest", back: null },
    ]);
    expect(rows(`SELECT d.id, d.name, d.normalizedName, sd.name AS seasonName, d.version FROM Design d JOIN SeasonDesign sd ON sd.id = d.seasonDesignId ORDER BY d.id`)).toEqual([
      { id: "d1", name: "Fog city", normalizedName: "fog city", seasonName: "Fog city", version: 1 },
      { id: "d2", name: "Logo only", normalizedName: "logo only", seasonName: "Logo only", version: 2 },
      { id: "d3", name: "Logo only", normalizedName: "logo only", seasonName: "Logo only", version: 2 },
      { id: "d4", name: "Fog city (2)", normalizedName: "fog city (2)", seasonName: "Fog city (2)", version: 2 },
      { id: "d5", name: "Logo only", normalizedName: "logo only", seasonName: "Logo only", version: 2 },
      { id: "d6", name: "Logo only", normalizedName: "logo only", seasonName: "Logo only", version: 2 },
    ]);
    expect(rows(`SELECT COUNT(*) AS n FROM Design WHERE seasonDesignId IS NULL`)).toEqual([{ n: 0 }]);
    for (const { id } of rows(`SELECT id FROM SeasonDesign WHERE id <> 'sdfog'`) as { id: string }[]) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(rows(`SELECT name FROM sqlite_master WHERE name = '_DesignMove'`)).toEqual([]);
    expect(rows(`PRAGMA foreign_key_check`)).toEqual([]);
  } finally { connection.close(); rmSync(directory, { recursive: true, force: true }); }
});
