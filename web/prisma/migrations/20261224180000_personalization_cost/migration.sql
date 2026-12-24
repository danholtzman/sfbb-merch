-- Personalizing an item can cost extra: each merchandise type has a default
-- cost, and an item can have its own. Null uses the type's default.
-- Everything starts at no charge, so no price changes.
ALTER TABLE "MerchType" ADD COLUMN "personalizationPriceCents" INTEGER NOT NULL DEFAULT 0 CHECK (typeof("personalizationPriceCents") = 'integer' AND "personalizationPriceCents" >= 0);
ALTER TABLE "MerchandiseStyle" ADD COLUMN "personalizationPriceCents" INTEGER CHECK ("personalizationPriceCents" IS NULL OR (typeof("personalizationPriceCents") = 'integer' AND "personalizationPriceCents" >= 0));
