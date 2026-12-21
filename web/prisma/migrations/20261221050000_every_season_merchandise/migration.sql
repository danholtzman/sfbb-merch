-- Every-season merchandise: an item with no season is offered every season.
-- StyleSeason lists the seasons that offer it; a season without a row skips it.
-- SQLite can't drop NOT NULL in place, so MerchandiseStyle is rebuilt.

PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_MerchandiseStyle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "seasonId" TEXT,
    "typeId" TEXT NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001',
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "manufacturerUrl" TEXT NOT NULL DEFAULT '',
    "productCode" TEXT NOT NULL DEFAULT '',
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
INSERT INTO "new_MerchandiseStyle" ("id", "seasonId", "typeId", "name", "description", "manufacturerUrl", "productCode", "unitPriceCents", "cut", "personalizable", "personalizationLabel", "personalizationMaxLength", "personalizationRequired", "position", "version", "createdAt", "updatedAt")
SELECT "id", "seasonId", "typeId", "name", "description", "manufacturerUrl", "productCode", "unitPriceCents", "cut", "personalizable", "personalizationLabel", "personalizationMaxLength", "personalizationRequired", "position", "version", "createdAt", "updatedAt" FROM "MerchandiseStyle";
DROP TABLE "MerchandiseStyle";
ALTER TABLE "new_MerchandiseStyle" RENAME TO "MerchandiseStyle";
CREATE INDEX "MerchandiseStyle_seasonId_position_idx" ON "MerchandiseStyle"("seasonId", "position");
CREATE INDEX "MerchandiseStyle_typeId_idx" ON "MerchandiseStyle"("typeId");

CREATE TABLE "StyleSeason" (
    "styleId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    PRIMARY KEY ("styleId", "seasonId"),
    CONSTRAINT "StyleSeason_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "MerchandiseStyle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StyleSeason_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "StyleSeason_seasonId_idx" ON "StyleSeason"("seasonId");
PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
