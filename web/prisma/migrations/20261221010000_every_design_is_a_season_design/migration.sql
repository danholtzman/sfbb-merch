-- Every design is a season design. Each item design not yet linked to one joins
-- its season's designs: it links to a season design with the same name and the
-- same front and back, or else becomes a new season design. Items with the same
-- name and artwork share one new season design. When the name is already taken
-- by a design with other artwork, the new one is numbered, like "Crest (2)", and
-- the item's design takes that name too.

CREATE TABLE "_DesignMove" (
    "seasonId" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "front" TEXT NOT NULL,
    "back" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "firstPosition" INTEGER NOT NULL,
    "seasonDesignId" TEXT,
    "newName" TEXT,
    "newNormalizedName" TEXT,
    "isNew" INTEGER NOT NULL DEFAULT 0
);

INSERT INTO "_DesignMove" ("seasonId", "normalizedName", "front", "back", "name", "firstPosition")
SELECT s."seasonId", d."normalizedName", COALESCE(d."frontArtworkId", ''), COALESCE(d."backArtworkId", ''), MIN(d."name"), MIN(d."position")
FROM "Design" d JOIN "MerchandiseStyle" s ON s."id" = d."styleId"
WHERE d."seasonDesignId" IS NULL
GROUP BY s."seasonId", d."normalizedName", COALESCE(d."frontArtworkId", ''), COALESCE(d."backArtworkId", '');

-- An existing season design with the same name and artwork.
UPDATE "_DesignMove" SET "seasonDesignId" = (
    SELECT sd."id" FROM "SeasonDesign" sd
    WHERE sd."seasonId" = "_DesignMove"."seasonId" AND sd."normalizedName" = "_DesignMove"."normalizedName"
      AND COALESCE(sd."frontArtworkId", '') = "_DesignMove"."front" AND COALESCE(sd."backArtworkId", '') = "_DesignMove"."back"
);
UPDATE "_DesignMove" SET "newName" = "name", "newNormalizedName" = "normalizedName" WHERE "seasonDesignId" IS NOT NULL;

-- New season designs, numbered after the first when the name is taken.
UPDATE "_DesignMove" SET "isNew" = 1 WHERE "seasonDesignId" IS NULL;
UPDATE "_DesignMove" SET "newName" = (
    SELECT CASE WHEN r."n" = 1 THEN m."name" ELSE rtrim(substr(m."name", 1, 54)) || ' (' || r."n" || ')' END
    FROM "_DesignMove" m JOIN (
        SELECT x."rowid" AS "id",
               ROW_NUMBER() OVER (PARTITION BY x."seasonId", x."normalizedName" ORDER BY x."firstPosition", x."front", x."back")
               + CASE WHEN EXISTS (SELECT 1 FROM "SeasonDesign" sd WHERE sd."seasonId" = x."seasonId" AND sd."normalizedName" = x."normalizedName") THEN 1 ELSE 0 END AS "n"
        FROM "_DesignMove" x WHERE x."isNew" = 1
    ) r ON r."id" = m."rowid"
    WHERE m."rowid" = "_DesignMove"."rowid"
) WHERE "isNew" = 1;
UPDATE "_DesignMove" SET "newNormalizedName" = CASE WHEN "newName" = "name" THEN "normalizedName" ELSE rtrim(substr("normalizedName", 1, 54)) || substr("newName", length(rtrim(substr("name", 1, 54))) + 1) END WHERE "isNew" = 1;
UPDATE "_DesignMove" SET "seasonDesignId" = lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))) WHERE "isNew" = 1;

INSERT INTO "SeasonDesign" ("id", "seasonId", "name", "normalizedName", "frontArtworkId", "backArtworkId", "position", "updatedAt")
SELECT m."seasonDesignId", m."seasonId", m."newName", m."newNormalizedName", NULLIF(m."front", ''), NULLIF(m."back", ''),
       COALESCE((SELECT MAX(sd."position") FROM "SeasonDesign" sd WHERE sd."seasonId" = m."seasonId"), -1)
       + ROW_NUMBER() OVER (PARTITION BY m."seasonId" ORDER BY m."firstPosition", m."newNormalizedName"),
       CURRENT_TIMESTAMP
FROM "_DesignMove" m WHERE m."isNew" = 1;

UPDATE "Design" SET
    "seasonDesignId" = (SELECT m."seasonDesignId" FROM "_DesignMove" m JOIN "MerchandiseStyle" s ON s."seasonId" = m."seasonId"
        WHERE s."id" = "Design"."styleId" AND m."normalizedName" = "Design"."normalizedName" AND m."front" = COALESCE("Design"."frontArtworkId", '') AND m."back" = COALESCE("Design"."backArtworkId", '')),
    "name" = (SELECT m."newName" FROM "_DesignMove" m JOIN "MerchandiseStyle" s ON s."seasonId" = m."seasonId"
        WHERE s."id" = "Design"."styleId" AND m."normalizedName" = "Design"."normalizedName" AND m."front" = COALESCE("Design"."frontArtworkId", '') AND m."back" = COALESCE("Design"."backArtworkId", '')),
    "normalizedName" = (SELECT m."newNormalizedName" FROM "_DesignMove" m JOIN "MerchandiseStyle" s ON s."seasonId" = m."seasonId"
        WHERE s."id" = "Design"."styleId" AND m."normalizedName" = "Design"."normalizedName" AND m."front" = COALESCE("Design"."frontArtworkId", '') AND m."back" = COALESCE("Design"."backArtworkId", '')),
    "version" = "version" + 1
WHERE "seasonDesignId" IS NULL;

UPDATE "MerchandiseStyle" SET "version" = "version" + 1 WHERE "id" IN (SELECT DISTINCT d."styleId" FROM "Design" d JOIN "_DesignMove" m ON m."seasonDesignId" = d."seasonDesignId");
UPDATE "Season" SET "version" = "version" + 1 WHERE "id" IN (SELECT DISTINCT "seasonId" FROM "_DesignMove");

DROP TABLE "_DesignMove";
