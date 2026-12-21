-- CreateTable
CREATE TABLE "ArtworkSwap" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "styleId" TEXT NOT NULL,
    "colorId" TEXT NOT NULL,
    "fromArtworkId" TEXT NOT NULL,
    "toArtworkId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ArtworkSwap_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "MerchandiseStyle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ArtworkSwap_colorId_fkey" FOREIGN KEY ("colorId") REFERENCES "StyleColor" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ArtworkSwap_fromArtworkId_fkey" FOREIGN KEY ("fromArtworkId") REFERENCES "Artwork" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ArtworkSwap_toArtworkId_fkey" FOREIGN KEY ("toArtworkId") REFERENCES "Artwork" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ArtworkSwap_check_0" CHECK ("fromArtworkId" <> "toArtworkId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArtworkSwap_colorId_fromArtworkId_key" ON "ArtworkSwap"("colorId", "fromArtworkId");

-- CreateIndex
CREATE INDEX "ArtworkSwap_styleId_idx" ON "ArtworkSwap"("styleId");

-- CreateIndex
CREATE INDEX "ArtworkSwap_fromArtworkId_idx" ON "ArtworkSwap"("fromArtworkId");

-- CreateIndex
CREATE INDEX "ArtworkSwap_toArtworkId_idx" ON "ArtworkSwap"("toArtworkId");
