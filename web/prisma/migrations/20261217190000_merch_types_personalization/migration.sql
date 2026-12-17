-- CreateTable
CREATE TABLE "MerchType" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "personalizable" BOOLEAN NOT NULL DEFAULT false,
    "personalizationLabel" TEXT NOT NULL DEFAULT '',
    "personalizationMaxLength" INTEGER NOT NULL DEFAULT 30,
    "personalizationRequired" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MerchType_check_0" CHECK (version >= 1),
    CONSTRAINT "MerchType_check_1" CHECK (position >= 0),
    CONSTRAINT "MerchType_check_2" CHECK (typeof(personalizationMaxLength) = 'integer' AND personalizationMaxLength BETWEEN 1 AND 200)
);

-- CreateIndex
CREATE UNIQUE INDEX "MerchType_normalizedName_key" ON "MerchType"("normalizedName");

-- Existing styles are all T-shirts.
INSERT INTO "MerchType" ("id", "name", "normalizedName", "position", "updatedAt")
VALUES ('00000000-0000-4000-8000-000000000001', 'T-shirt', 't-shirt', 0, CURRENT_TIMESTAMP);

-- RedefineTables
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
    "position" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MerchandiseStyle_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MerchandiseStyle_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "MerchType" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MerchandiseStyle_check_0" CHECK (cut IN ('classic', 'fitted', 'long', 'bottle', 'plain')),
    CONSTRAINT "MerchandiseStyle_check_1" CHECK (typeof(unitPriceCents) = 'integer' AND unitPriceCents BETWEEN 0 AND 2147483647),
    CONSTRAINT "MerchandiseStyle_check_2" CHECK (version >= 1),
    CONSTRAINT "MerchandiseStyle_check_3" CHECK (position >= 0)
);
INSERT INTO "new_MerchandiseStyle" ("id", "seasonId", "typeId", "name", "description", "manufacturerUrl", "unitPriceCents", "cut", "position", "version", "createdAt", "updatedAt")
SELECT "id", "seasonId", '00000000-0000-4000-8000-000000000001', "name", "description", "manufacturerUrl", "unitPriceCents", "cut", "position", "version", "createdAt", "updatedAt" FROM "MerchandiseStyle";
DROP TABLE "MerchandiseStyle";
ALTER TABLE "new_MerchandiseStyle" RENAME TO "MerchandiseStyle";
CREATE INDEX "MerchandiseStyle_seasonId_position_idx" ON "MerchandiseStyle"("seasonId", "position");
CREATE INDEX "MerchandiseStyle_typeId_idx" ON "MerchandiseStyle"("typeId");
PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- AlterTable
ALTER TABLE "OrderLine" ADD COLUMN "personalization" TEXT NOT NULL DEFAULT '';
