-- CreateTable
CREATE TABLE "SwapPlacement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "swapId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "x" REAL NOT NULL,
    "y" REAL NOT NULL,
    "width" REAL NOT NULL,
    "rotation" REAL NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "SwapPlacement_swapId_fkey" FOREIGN KEY ("swapId") REFERENCES "ArtworkSwap" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SwapPlacement_check_0" CHECK (side IN ('front', 'back')),
    CONSTRAINT "SwapPlacement_check_1" CHECK (version >= 1),
    CONSTRAINT "SwapPlacement_check_2" CHECK (x BETWEEN 0 AND 100 AND y BETWEEN 0 AND 100),
    CONSTRAINT "SwapPlacement_check_3" CHECK (width BETWEEN 5 AND 90),
    CONSTRAINT "SwapPlacement_check_4" CHECK (rotation BETWEEN -180 AND 180)
);

-- CreateIndex
CREATE UNIQUE INDEX "SwapPlacement_swapId_side_key" ON "SwapPlacement"("swapId", "side");
