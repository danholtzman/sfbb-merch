-- Merchandise groups: several items of one season share one shop card and one color selector.
-- CreateTable
CREATE TABLE "MerchGroup" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "seasonId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MerchGroup_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MerchGroup_check_0" CHECK (version >= 1)
);

-- CreateTable
CREATE TABLE "MerchGroupItem" (
    "groupId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    PRIMARY KEY ("groupId", "styleId"),
    CONSTRAINT "MerchGroupItem_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "MerchGroup" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MerchGroupItem_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "MerchandiseStyle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MerchGroupItem_check_0" CHECK (position >= 0)
);

-- CreateTable
CREATE TABLE "MerchGroupColor" (
    "groupId" TEXT NOT NULL,
    "colorId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    PRIMARY KEY ("groupId", "colorId"),
    CONSTRAINT "MerchGroupColor_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "MerchGroup" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MerchGroupColor_colorId_fkey" FOREIGN KEY ("colorId") REFERENCES "StyleColor" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MerchGroupColor_check_0" CHECK (position >= 0)
);

-- CreateIndex
CREATE INDEX "MerchGroup_seasonId_idx" ON "MerchGroup"("seasonId");
-- CreateIndex
CREATE UNIQUE INDEX "MerchGroupItem_seasonId_styleId_key" ON "MerchGroupItem"("seasonId", "styleId");
-- CreateIndex
CREATE INDEX "MerchGroupItem_styleId_idx" ON "MerchGroupItem"("styleId");
-- CreateIndex
CREATE INDEX "MerchGroupColor_colorId_idx" ON "MerchGroupColor"("colorId");
