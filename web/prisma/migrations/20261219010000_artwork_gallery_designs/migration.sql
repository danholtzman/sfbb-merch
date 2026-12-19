-- Artwork sets are replaced by a shared artwork gallery and per-item designs.
-- Every artwork image already uploaded becomes a gallery entry. Every item keeps
-- the sets it offered (and any set its orders or placements used) as its own
-- designs, with the same names, artwork and placements. Orders keep their design.

PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "Artwork" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Artwork_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Artwork_assetId_key" ON "Artwork"("assetId");

-- One gallery entry per artwork image, named after the first set that used it.
INSERT INTO "Artwork" ("id", "name", "assetId", "createdAt")
SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
       u."name", u."assetId", a."createdAt"
FROM (
    SELECT "assetId", "name" FROM (
        SELECT "assetId", "name", ROW_NUMBER() OVER (PARTITION BY "assetId" ORDER BY "createdAt", "rank") AS "n" FROM (
            SELECT "frontAssetId" AS "assetId", substr("name" || ' (front)', 1, 60) AS "name", "createdAt", 0 AS "rank" FROM "ArtworkSet" WHERE "frontAssetId" IS NOT NULL
            UNION ALL
            SELECT "backAssetId", substr("name" || ' (back)', 1, 60), "createdAt", 1 FROM "ArtworkSet" WHERE "backAssetId" IS NOT NULL
        )
    ) WHERE "n" = 1
) u JOIN "Asset" a ON a."id" = u."assetId";

-- Every (item, set) pair in use becomes one design of that item.
CREATE TEMP TABLE "DesignMap" ("styleId" TEXT NOT NULL, "artworkSetId" TEXT NOT NULL, "designId" TEXT NOT NULL, "position" INTEGER NOT NULL, PRIMARY KEY ("styleId", "artworkSetId"));
INSERT INTO "DesignMap" ("styleId", "artworkSetId", "designId", "position")
SELECT "styleId", "artworkSetId",
       lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
       MIN("position")
FROM (
    SELECT "styleId", "artworkSetId", "position" FROM "StyleArtworkSet"
    UNION ALL SELECT "styleId", "artworkSetId", 1000 FROM "Placement"
    UNION ALL SELECT "styleId", "artworkSetId", 1000 FROM "OrderLine" WHERE "artworkSetId" IS NOT NULL
) GROUP BY "styleId", "artworkSetId";

CREATE TABLE "Design" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "styleId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "frontArtworkId" TEXT,
    "backArtworkId" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Design_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "MerchandiseStyle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Design_frontArtworkId_fkey" FOREIGN KEY ("frontArtworkId") REFERENCES "Artwork" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Design_backArtworkId_fkey" FOREIGN KEY ("backArtworkId") REFERENCES "Artwork" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Design_check_0" CHECK (version >= 1),
    CONSTRAINT "Design_check_1" CHECK (position >= 0)
);
INSERT INTO "Design" ("id", "styleId", "name", "normalizedName", "frontArtworkId", "backArtworkId", "position", "version", "createdAt", "updatedAt")
SELECT m."designId", m."styleId", s."name", s."normalizedName",
       (SELECT a."id" FROM "Artwork" a WHERE a."assetId" = s."frontAssetId"),
       (SELECT a."id" FROM "Artwork" a WHERE a."assetId" = s."backAssetId"),
       m."position", 1, s."createdAt", s."updatedAt"
FROM "DesignMap" m JOIN "ArtworkSet" s ON s."id" = m."artworkSetId";
CREATE UNIQUE INDEX "Design_styleId_normalizedName_key" ON "Design"("styleId", "normalizedName");
CREATE INDEX "Design_styleId_position_idx" ON "Design"("styleId", "position");
CREATE INDEX "Design_frontArtworkId_idx" ON "Design"("frontArtworkId");
CREATE INDEX "Design_backArtworkId_idx" ON "Design"("backArtworkId");

CREATE TABLE "new_Placement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "styleId" TEXT NOT NULL,
    "designId" TEXT NOT NULL,
    "colorId" TEXT,
    "side" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "x" REAL NOT NULL,
    "y" REAL NOT NULL,
    "width" REAL NOT NULL,
    "rotation" REAL NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "Placement_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "MerchandiseStyle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Placement_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Placement_colorId_fkey" FOREIGN KEY ("colorId") REFERENCES "StyleColor" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Placement_check_0" CHECK (side IN ('front', 'back')),
    CONSTRAINT "Placement_check_1" CHECK ((colorId IS NULL AND scopeKey = 'all') OR (colorId IS NOT NULL AND scopeKey = colorId)),
    CONSTRAINT "Placement_check_2" CHECK (version >= 1),
    CONSTRAINT "Placement_check_3" CHECK (x BETWEEN 0 AND 100 AND y BETWEEN 0 AND 100),
    CONSTRAINT "Placement_check_4" CHECK (width BETWEEN 5 AND 90),
    CONSTRAINT "Placement_check_5" CHECK (rotation BETWEEN -180 AND 180)
);
INSERT INTO "new_Placement" ("id", "styleId", "designId", "colorId", "side", "scopeKey", "x", "y", "width", "rotation", "version")
SELECT p."id", p."styleId", m."designId", p."colorId", p."side", p."scopeKey", p."x", p."y", p."width", p."rotation", p."version"
FROM "Placement" p JOIN "DesignMap" m ON m."styleId" = p."styleId" AND m."artworkSetId" = p."artworkSetId";
DROP TABLE "Placement";
ALTER TABLE "new_Placement" RENAME TO "Placement";
CREATE UNIQUE INDEX "Placement_styleId_designId_side_scopeKey_key" ON "Placement"("styleId", "designId", "side", "scopeKey");

CREATE TABLE "new_OrderLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "designId" TEXT,
    "colorId" TEXT NOT NULL,
    "sizeId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceCents" INTEGER NOT NULL,
    "styleName" TEXT NOT NULL,
    "designName" TEXT NOT NULL DEFAULT '',
    "colorName" TEXT NOT NULL,
    "colorHex" TEXT NOT NULL,
    "sizeLabel" TEXT NOT NULL,
    "personalization" TEXT NOT NULL DEFAULT '',
    "position" INTEGER NOT NULL,
    CONSTRAINT "OrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderLine_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "MerchandiseStyle" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderLine_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderLine_colorId_fkey" FOREIGN KEY ("colorId") REFERENCES "StyleColor" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderLine_sizeId_fkey" FOREIGN KEY ("sizeId") REFERENCES "StyleSize" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderLine_check_0" CHECK (typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 2147483647),
    CONSTRAINT "OrderLine_check_1" CHECK (typeof(unitPriceCents) = 'integer' AND unitPriceCents BETWEEN 0 AND 2147483647),
    CONSTRAINT "OrderLine_check_2" CHECK (position >= 0),
    CONSTRAINT "OrderLine_check_3" CHECK (("designId" IS NULL) = ("designName" = ''))
);
INSERT INTO "new_OrderLine" ("id", "orderId", "styleId", "designId", "colorId", "sizeId", "quantity", "unitPriceCents", "styleName", "designName", "colorName", "colorHex", "sizeLabel", "personalization", "position")
SELECT l."id", l."orderId", l."styleId", m."designId", l."colorId", l."sizeId", l."quantity", l."unitPriceCents", l."styleName", l."artworkSetName", l."colorName", l."colorHex", l."sizeLabel", l."personalization", l."position"
FROM "OrderLine" l LEFT JOIN "DesignMap" m ON m."styleId" = l."styleId" AND m."artworkSetId" = l."artworkSetId";
DROP TABLE "OrderLine";
ALTER TABLE "new_OrderLine" RENAME TO "OrderLine";
CREATE INDEX "OrderLine_orderId_position_idx" ON "OrderLine"("orderId", "position");
CREATE INDEX "OrderLine_styleId_idx" ON "OrderLine"("styleId");
CREATE INDEX "OrderLine_designId_idx" ON "OrderLine"("designId");
CREATE INDEX "OrderLine_colorId_idx" ON "OrderLine"("colorId");
CREATE INDEX "OrderLine_sizeId_idx" ON "OrderLine"("sizeId");

DROP TABLE "StyleArtworkSet";
DROP TABLE "ArtworkSet";
DROP TABLE "DesignMap";

PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
