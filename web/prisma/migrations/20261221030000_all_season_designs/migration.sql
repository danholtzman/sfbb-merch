-- All-season designs: a season design with no season appears in every season's
-- designs. SQLite can't drop NOT NULL in place, so the table is rebuilt.

PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_SeasonDesign" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "seasonId" TEXT,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "frontArtworkId" TEXT,
    "backArtworkId" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SeasonDesign_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SeasonDesign_frontArtworkId_fkey" FOREIGN KEY ("frontArtworkId") REFERENCES "Artwork" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "SeasonDesign_backArtworkId_fkey" FOREIGN KEY ("backArtworkId") REFERENCES "Artwork" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "SeasonDesign_check_0" CHECK (version >= 1),
    CONSTRAINT "SeasonDesign_check_1" CHECK (position >= 0)
);
INSERT INTO "new_SeasonDesign" ("id", "seasonId", "name", "normalizedName", "frontArtworkId", "backArtworkId", "position", "version", "createdAt", "updatedAt")
SELECT "id", "seasonId", "name", "normalizedName", "frontArtworkId", "backArtworkId", "position", "version", "createdAt", "updatedAt" FROM "SeasonDesign";
DROP TABLE "SeasonDesign";
ALTER TABLE "new_SeasonDesign" RENAME TO "SeasonDesign";
CREATE UNIQUE INDEX "SeasonDesign_seasonId_normalizedName_key" ON "SeasonDesign"("seasonId", "normalizedName");
CREATE INDEX "SeasonDesign_seasonId_position_idx" ON "SeasonDesign"("seasonId", "position");
-- NULLs are distinct in a unique index, so all-season names need their own.
CREATE UNIQUE INDEX "SeasonDesign_allSeasons_normalizedName_key" ON "SeasonDesign"("normalizedName") WHERE "seasonId" IS NULL;
PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
