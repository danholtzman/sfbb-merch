import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import SQLite from "better-sqlite3";
import { expect, it } from "vitest";

it("turns artwork sets into gallery artwork and per-item designs, keeping placements and orders", () => {
  const directory = mkdtempSync(join(tmpdir(), "sfbb-gallery-migration-"));
  const connection = new SQLite(join(directory, "test.sqlite"));
  try {
    const migrations = resolve("prisma/migrations"), names = readdirSync(migrations).filter(n => /^\d/.test(n)).sort();
    const target = names.findIndex(n => n.endsWith("artwork_gallery_designs"));
    for (const name of names.slice(0, target)) connection.exec(readFileSync(join(migrations, name, "migration.sql"), "utf8"));
    connection.exec(`
      INSERT INTO Season (id,name,opensOn,closesOn,updatedAt) VALUES ('s1','S1','2026-01-01','2026-01-31',CURRENT_TIMESTAMP);
      INSERT INTO Asset (id,mime,width,height,byteSize,storageKey,sha256) VALUES ('a1','image/png',1,1,1,'k1','h'),('a2','image/png',1,1,1,'k2','h'),('a3','image/png',1,1,1,'k3','h');
      INSERT INTO ArtworkSet (id,seasonId,name,normalizedName,frontAssetId,backAssetId,position,updatedAt) VALUES ('set1','s1','Season artwork','season artwork','a1','a2',0,CURRENT_TIMESTAMP),('set2','s1','Alt','alt','a3',NULL,1,CURRENT_TIMESTAMP),('set3','s1','Old','old','a1',NULL,2,CURRENT_TIMESTAMP),('unused','s1','Unused','unused',NULL,NULL,3,CURRENT_TIMESTAMP);
      INSERT INTO MerchandiseStyle (id,seasonId,name,description,unitPriceCents,cut,updatedAt) VALUES ('st1','s1','Tee','',2500,'classic',CURRENT_TIMESTAMP),('st2','s1','Hoodie','',4000,'classic',CURRENT_TIMESTAMP);
      INSERT INTO StyleArtworkSet (id,styleId,artworkSetId,position) VALUES ('x1','st1','set1',0),('x2','st1','set2',1),('x3','st2','set1',0);
      INSERT INTO StyleColor (id,styleId,name,normalizedName,hex,position) VALUES ('c1','st1','Blue','blue','#000000',0),('c2','st2','Red','red','#000000',0);
      INSERT INTO StyleSize (id,styleId,label,normalizedLabel,position) VALUES ('z1','st1','L','l',0),('z2','st2','L','l',0);
      INSERT INTO Placement (id,styleId,artworkSetId,colorId,side,scopeKey,x,y,width,rotation) VALUES ('p1','st1','set1',NULL,'front','all',50,50,25,0),('p2','st2','set1','c2','front','c2',40,40,20,0),('p3','st1','set2',NULL,'front','all',10,10,10,0);
      INSERT INTO "Order" (id,code,seasonId,fullName,updatedAt) VALUES ('o1','ABC123','s1','A',CURRENT_TIMESTAMP);
      INSERT INTO OrderLine (id,orderId,styleId,artworkSetId,colorId,sizeId,quantity,unitPriceCents,styleName,artworkSetName,colorName,colorHex,sizeLabel,position) VALUES ('l1','o1','st1','set1','c1','z1',1,2500,'Tee','Season artwork','Blue','#000000','L',0),('l2','o1','st2','set3','c2','z2',1,4000,'Hoodie','Old','Red','#000000','L',1);`);
    for (const name of names.slice(target)) connection.exec(readFileSync(join(migrations, name, "migration.sql"), "utf8"));
    const rows = (sql: string) => connection.prepare(sql).all();
    // One gallery entry per image, named after the first set that used it.
    expect(rows(`SELECT name, assetId FROM Artwork ORDER BY assetId`)).toEqual([{ name: "Season artwork (front)", assetId: "a1" }, { name: "Season artwork (back)", assetId: "a2" }, { name: "Alt (front)", assetId: "a3" }]);
    // Each item keeps its sets as designs; a set only an order used is kept for that order.
    expect(rows(`SELECT d.styleId, d.name, fa.assetId AS front, ba.assetId AS back FROM Design d LEFT JOIN Artwork fa ON fa.id = d.frontArtworkId LEFT JOIN Artwork ba ON ba.id = d.backArtworkId ORDER BY d.styleId, d.position`)).toEqual([
      { styleId: "st1", name: "Season artwork", front: "a1", back: "a2" }, { styleId: "st1", name: "Alt", front: "a3", back: null },
      { styleId: "st2", name: "Season artwork", front: "a1", back: "a2" }, { styleId: "st2", name: "Old", front: "a1", back: null },
    ]);
    expect(rows(`SELECT p.id, d.name, d.styleId FROM Placement p JOIN Design d ON d.id = p.designId ORDER BY p.id`)).toEqual([{ id: "p1", name: "Season artwork", styleId: "st1" }, { id: "p2", name: "Season artwork", styleId: "st2" }, { id: "p3", name: "Alt", styleId: "st1" }]);
    expect(rows(`SELECT l.id, d.name, l.designName, d.styleId FROM OrderLine l JOIN Design d ON d.id = l.designId ORDER BY l.id`)).toEqual([{ id: "l1", name: "Season artwork", designName: "Season artwork", styleId: "st1" }, { id: "l2", name: "Old", designName: "Old", styleId: "st2" }]);
    for (const { id } of rows(`SELECT id FROM Design UNION ALL SELECT id FROM Artwork`) as { id: string }[]) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(rows(`SELECT name FROM sqlite_master WHERE name LIKE '%ArtworkSet%'`)).toEqual([]);
    expect(rows(`PRAGMA foreign_key_check`)).toEqual([]);
  } finally { connection.close(); rmSync(directory, { recursive: true, force: true }); }
});
