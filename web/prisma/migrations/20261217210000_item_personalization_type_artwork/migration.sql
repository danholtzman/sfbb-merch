-- Personalization moves from merchandise types to each merchandise item.
-- Types gain a setting for whether their items carry artwork.
-- Order lines for items without artwork have no artwork set.

PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_MerchandiseStyle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "seasonId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001',
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "manufacturerUrl" TEXT NOT NULL DEFAULT '',
    "unitPriceCents" INTEGER NOT NULL,
    "cut" TEXT NOT NULL,
    "personalizable" BOOLEAN NOT NULL DEFAULT false,
    "personalizationLabel" TEXT NOT NULL DEFAULT '',
    "personalizationMaxLength" INTEGER NOT NULL DEFAULT 30,
    "personalizationRequired" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MerchandiseStyle_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MerchandiseStyle_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "MerchType" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MerchandiseStyle_check_0" CHECK (cut IN ('classic', 'fitted', 'long', 'bottle', 'plain')),
    CONSTRAINT "MerchandiseStyle_check_1" CHECK (typeof(unitPriceCents) = 'integer' AND unitPriceCents BETWEEN 0 AND 2147483647),
    CONSTRAINT "MerchandiseStyle_check_2" CHECK (version >= 1),
    CONSTRAINT "MerchandiseStyle_check_3" CHECK (position >= 0),
    CONSTRAINT "MerchandiseStyle_check_4" CHECK (typeof(personalizationMaxLength) = 'integer' AND personalizationMaxLength BETWEEN 1 AND 200)
);
-- Each item keeps the personalization rules its type had.
INSERT INTO "new_MerchandiseStyle" ("id", "seasonId", "typeId", "name", "description", "manufacturerUrl", "unitPriceCents", "cut", "personalizable", "personalizationLabel", "personalizationMaxLength", "personalizationRequired", "position", "version", "createdAt", "updatedAt")
SELECT s."id", s."seasonId", s."typeId", s."name", s."description", s."manufacturerUrl", s."unitPriceCents", s."cut", t."personalizable", t."personalizationLabel", t."personalizationMaxLength", t."personalizationRequired", s."position", s."version", s."createdAt", s."updatedAt"
FROM "MerchandiseStyle" s JOIN "MerchType" t ON t."id" = s."typeId";
DROP TABLE "MerchandiseStyle";
ALTER TABLE "new_MerchandiseStyle" RENAME TO "MerchandiseStyle";
CREATE INDEX "MerchandiseStyle_seasonId_position_idx" ON "MerchandiseStyle"("seasonId", "position");
CREATE INDEX "MerchandiseStyle_typeId_idx" ON "MerchandiseStyle"("typeId");

CREATE TABLE "new_MerchType" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "supportsArtwork" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MerchType_check_0" CHECK (version >= 1),
    CONSTRAINT "MerchType_check_1" CHECK (position >= 0)
);
-- Every existing type has artwork today.
INSERT INTO "new_MerchType" ("id", "name", "normalizedName", "supportsArtwork", "position", "version", "createdAt", "updatedAt")
SELECT "id", "name", "normalizedName", true, "position", "version", "createdAt", "updatedAt" FROM "MerchType";
DROP TABLE "MerchType";
ALTER TABLE "new_MerchType" RENAME TO "MerchType";
CREATE UNIQUE INDEX "MerchType_normalizedName_key" ON "MerchType"("normalizedName");

CREATE TABLE "new_OrderLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "artworkSetId" TEXT,
    "colorId" TEXT NOT NULL,
    "sizeId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceCents" INTEGER NOT NULL,
    "styleName" TEXT NOT NULL,
    "artworkSetName" TEXT NOT NULL DEFAULT '',
    "colorName" TEXT NOT NULL,
    "colorHex" TEXT NOT NULL,
    "sizeLabel" TEXT NOT NULL,
    "personalization" TEXT NOT NULL DEFAULT '',
    "position" INTEGER NOT NULL,
    CONSTRAINT "OrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderLine_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "MerchandiseStyle" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderLine_artworkSetId_fkey" FOREIGN KEY ("artworkSetId") REFERENCES "ArtworkSet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderLine_colorId_fkey" FOREIGN KEY ("colorId") REFERENCES "StyleColor" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderLine_sizeId_fkey" FOREIGN KEY ("sizeId") REFERENCES "StyleSize" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderLine_check_0" CHECK (typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 2147483647),
    CONSTRAINT "OrderLine_check_1" CHECK (typeof(unitPriceCents) = 'integer' AND unitPriceCents BETWEEN 0 AND 2147483647),
    CONSTRAINT "OrderLine_check_2" CHECK (position >= 0),
    CONSTRAINT "OrderLine_check_3" CHECK (("artworkSetId" IS NULL) = ("artworkSetName" = ''))
);
INSERT INTO "new_OrderLine" ("id", "orderId", "styleId", "artworkSetId", "colorId", "sizeId", "quantity", "unitPriceCents", "styleName", "artworkSetName", "colorName", "colorHex", "sizeLabel", "personalization", "position")
SELECT "id", "orderId", "styleId", "artworkSetId", "colorId", "sizeId", "quantity", "unitPriceCents", "styleName", "artworkSetName", "colorName", "colorHex", "sizeLabel", "personalization", "position" FROM "OrderLine";
DROP TABLE "OrderLine";
ALTER TABLE "new_OrderLine" RENAME TO "OrderLine";
CREATE INDEX "OrderLine_orderId_position_idx" ON "OrderLine"("orderId", "position");
CREATE INDEX "OrderLine_styleId_idx" ON "OrderLine"("styleId");
CREATE INDEX "OrderLine_artworkSetId_idx" ON "OrderLine"("artworkSetId");
CREATE INDEX "OrderLine_colorId_idx" ON "OrderLine"("colorId");
CREATE INDEX "OrderLine_sizeId_idx" ON "OrderLine"("sizeId");

PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
