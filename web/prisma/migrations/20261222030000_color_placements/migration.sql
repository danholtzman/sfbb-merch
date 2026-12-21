-- CreateTable
CREATE TABLE "ColorPlacement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "colorId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "x" REAL NOT NULL,
    "y" REAL NOT NULL,
    "width" REAL NOT NULL,
    "rotation" REAL NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "ColorPlacement_colorId_fkey" FOREIGN KEY ("colorId") REFERENCES "StyleColor" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ColorPlacement_check_0" CHECK (side IN ('front', 'back')),
    CONSTRAINT "ColorPlacement_check_1" CHECK (version >= 1),
    CONSTRAINT "ColorPlacement_check_2" CHECK (x BETWEEN 0 AND 100 AND y BETWEEN 0 AND 100),
    CONSTRAINT "ColorPlacement_check_3" CHECK (width BETWEEN 5 AND 90),
    CONSTRAINT "ColorPlacement_check_4" CHECK (rotation BETWEEN -180 AND 180)
);

-- CreateIndex
CREATE UNIQUE INDEX "ColorPlacement_colorId_side_key" ON "ColorPlacement"("colorId", "side");
