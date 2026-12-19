-- Merchandise types decide whether their items come in sizes and colors,
-- what sizes are called, and which sizes new items start with.
ALTER TABLE "MerchType" ADD COLUMN "hasSizes" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "MerchType" ADD COLUMN "sizeLabel" TEXT NOT NULL DEFAULT 'Size';
ALTER TABLE "MerchType" ADD COLUMN "defaultSizes" TEXT NOT NULL DEFAULT 'XS, S, M, L, XL, 2XL, 3XL';
ALTER TABLE "MerchType" ADD COLUMN "hasColors" BOOLEAN NOT NULL DEFAULT true;
