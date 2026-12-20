-- Season designs: a season's designs are set up once and each item that offers
-- one keeps its own linked design (with its own placements and orders).
-- Existing designs that share a name and the same artwork across a season's
-- items become one season design, linked to each of those items.

CREATE TABLE "SeasonDesign" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "seasonId" TEXT NOT NULL,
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
CREATE UNIQUE INDEX "SeasonDesign_seasonId_normalizedName_key" ON "SeasonDesign"("seasonId", "normalizedName");
CREATE INDEX "SeasonDesign_seasonId_position_idx" ON "SeasonDesign"("seasonId", "position");

ALTER TABLE "Design" ADD COLUMN "seasonDesignId" TEXT REFERENCES "SeasonDesign" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Design_styleId_seasonDesignId_key" ON "Design"("styleId", "seasonDesignId");
CREATE INDEX "Design_seasonDesignId_idx" ON "Design"("seasonDesignId");

-- Same name and same front (required) and back artwork on every item of a season.
INSERT INTO "SeasonDesign" ("id", "seasonId", "name", "normalizedName", "frontArtworkId", "backArtworkId", "position", "updatedAt")
SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
       g."seasonId", g."name", g."normalizedName", g."frontArtworkId", g."backArtworkId",
       ROW_NUMBER() OVER (PARTITION BY g."seasonId" ORDER BY g."firstPosition", g."normalizedName") - 1,
       CURRENT_TIMESTAMP
FROM (
    SELECT s."seasonId", MIN(d."name") AS "name", d."normalizedName", MIN(d."frontArtworkId") AS "frontArtworkId", MIN(d."backArtworkId") AS "backArtworkId", MIN(d."position") AS "firstPosition"
    FROM "Design" d JOIN "MerchandiseStyle" s ON s."id" = d."styleId"
    GROUP BY s."seasonId", d."normalizedName"
    HAVING COUNT(DISTINCT COALESCE(d."frontArtworkId", '')) = 1 AND COUNT(DISTINCT COALESCE(d."backArtworkId", '')) = 1 AND MIN(d."frontArtworkId") IS NOT NULL
) g;

UPDATE "Design" SET "seasonDesignId" = (
    SELECT sd."id" FROM "SeasonDesign" sd JOIN "MerchandiseStyle" s ON s."seasonId" = sd."seasonId"
    WHERE s."id" = "Design"."styleId" AND sd."normalizedName" = "Design"."normalizedName"
);
