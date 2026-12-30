export type Id = string;
export type Side = "front" | "back";
export type Role = "member" | "admin";
export type Progress = "OPEN" | "DELIVERED_UNPAID" | "COMPLETE";
export type Lifecycle = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type PlacementValues = { x: number; y: number; width: number; rotation: number };
export type Actor = { role: Role; sessionId: Id };
export type RequestContext = { actor: Actor; now: Date };
export type ServiceResult<T> = Promise<T>;
export type OrderLineInput = { styleId: Id; designId: Id | null; colorId: Id; sizeId: Id; quantity: number; personalization?: string };
export type AdminOrderLineInput = OrderLineInput & { unitPriceCents: number; originalLineId?: Id };
export type OrderLineView = OrderLineInput & { id: Id; unitPriceCents: number; styleName: string; designName: string; colorName: string; colorHex: string; sizeLabel: string; personalization: string };
export type OrderView = { id: Id; code: string; seasonId: Id; fullName: string; note: string; progress: Progress; cancelled: boolean; version: number; lines: OrderLineView[]; amountOwedCents: number };
export type Cut = "classic" | "fitted" | "long" | "bottle" | "plain";
/** priceCents is what personalizing adds to each unit. ownPriceCents is the item's own cost, or null when it uses its type's default. */
export type PersonalizationView = { label: string; maxLength: number; required: boolean; priceCents: number; ownPriceCents: number | null };
/**
 * hasSizes/hasColors off: items keep one hidden size or color and members don't choose it.
 * sizeLabel is what sizes are called, such as "Capacity". defaultSizes start new items.
 * multiSizeItem/multiColorItem name an item with more than one size or color, which
 * keeps that setting from being turned off.
 */
export type MerchTypeView = { id: Id; name: string; supportsArtwork: boolean; hasSizes: boolean; sizeLabel: string; defaultSizes: string[]; hasColors: boolean; personalizationPriceCents: number; position: number; version: number; styleCount: number; multiSizeItem: string | null; multiColorItem: string | null };
export type ColorView = { id: Id; name: string; hex: string; position: number };
/** priceCents is the size's own price, or null when it uses the item's default price. */
export type SizeView = { id: Id; label: string; position: number; priceCents?: number | null };
/** everySeason: the item has no season of its own (seasonId null) and is offered in each season that doesn't skip it. */
export type StyleView = { id: Id; seasonId: Id | null; everySeason: boolean; name: string; description: string; manufacturerUrl: string; unitPriceCents: number; cut: Cut; typeId: Id; typeName: string; supportsArtwork: boolean; hasSizes: boolean; sizeLabel: string; hasColors: boolean; personalization: PersonalizationView | null; version: number; colors: ColorView[]; sizes: SizeView[]; designs: DesignView[]; backPhotoColorIds?: Id[]; artworkSwaps?: ArtworkSwapView[] };
/** Items that share one shop card. colorIds: the colors members see, in order. */
export type ShopGroupView = { id: Id; styleIds: Id[]; colorIds: Id[] };
/** A group as admins see it. Its name isn't sent to members. */
export type MerchGroupView = ShopGroupView & { name: string; version: number };
/** On one color of an item, every design shows toArtworkId wherever it would show fromArtworkId. */
/** placedSides: the sides where the swap has its own placement, used by every design showing it on that color. */
export type ArtworkSwapView = { id: Id; colorId: Id; fromArtworkId: Id; toArtworkId: Id; toAssetId: Id; placedSides?: Side[] };
/** A design members can choose for one item. Front and back artwork come from the gallery. */
export type DesignView = { id: Id; styleId: Id; seasonDesignId?: Id | null; name: string; frontArtworkId: Id | null; backArtworkId: Id | null; frontAssetId: Id | null; backAssetId: Id | null; position: number; version: number };
/** Where a gallery artwork is used: one side of one design. */
export type ArtworkUsage = { seasonId: Id; seasonName: string; published: boolean; styleId: Id; styleName: string; designId: Id; designName: string; side: Side };
/** One image in the shared artwork gallery. */
export type ArtworkView = { id: Id; name: string; assetId: Id; url: string; width: number; height: number; createdAt: string; usage: ArtworkUsage[] };
export type SeasonView = { id: Id; name: string; opensOn: string; closesOn: string; announcement: string; lifecycle: Lifecycle; version: number };
export type AssetView = { id: Id; url: string; mime: "image/png" | "image/jpeg"; width: number; height: number; byteSize: number };
/** A design set up once for a season; items offer it through their own linked design. */
/**
 * allSeasons: the design has no season of its own and appears in every season (seasonId null).
 * offeredIn: for an all-seasons design, each season whose items offer it, with how many items.
 */
export type SeasonDesignView = { id: Id; seasonId: Id | null; allSeasons: boolean; offeredIn: Array<{ seasonId: Id; name: string; items: number }>; name: string; frontArtworkId: Id | null; backArtworkId: Id | null; frontAssetId: Id | null; backAssetId: Id | null; position: number; version: number };
/** One item that can carry artwork, and which season designs it offers. locked: the item's design has orders. everySeason: it can offer only all-seasons designs. */
export type SeasonDesignItem = { id: Id; name: string; everySeason: boolean; typeId: Id; typeName: string; colors: string[]; designCount: number; offers: Array<{ seasonDesignId: Id; designId: Id; locked: boolean }> };
export type SeasonDesignsSnapshot = { designs: SeasonDesignView[]; items: SeasonDesignItem[] };
