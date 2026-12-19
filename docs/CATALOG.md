# Catalog implementation and handoffs

Stage 5 adds production shirt style administration to the selected season's Merchandise tab. The static mockups and `SFBB-MERCH-SPEC.md` remain the design authority. Artwork/blank-photo uploads and durable image composition are Stage 6; placement editing is Stage 10. The current previews are labelled sample blanks and never substitute invented artwork for a missing front/back PNG.

## User interface

The Merchandise panel uses its full width. The collection toolbar has Merchandise types and + Add merchandise actions. Artwork lives in the shared gallery on the admin Artwork tab (see [ARTWORK.md](ARTWORK.md)). Each item's name, type chip, price, and outlined Manage merchandise button share one header. Color/size summaries, color preview selection, and separate front/back blanks fill the section. A Preview design selector appears only when the item has more than one design. If a saved color or design disappears, the preview falls back to the first remaining color/design by stable ID. Items whose type has no artwork show the blank product with “No artwork” and no placement links.

The admin screens say “merchandise” throughout. The code and API still call an item a style (`MerchandiseStyle`, `/api/admin/styles`).

## Adding merchandise

Add merchandise is a two-step modal. Step 1 asks “What kind of merchandise?” and lists every merchandise type with whether it supports artwork. Step 2 is titled “Add <type>” and shows, in order: the chosen type with a Change type link, an optional Start from select listing this season's items of the same type, name, description, manufacturer URL and an optional product code, the item's personalization settings, Designs (only for types that support artwork), Colors and product photos (each color row has its name, swatch, and Front/Back photo slots), and Sizes and prices (the default price, then one row per size with its name, an optional own price, Use default and Remove, and + Add size). Back and Change type return to step 1 and clear the form.

Defaults are $25, Band blue, XS through 3XL and no personalization. + Add color adds a row named like “Color 2”. Start from prefills editable values from an existing item, including its personalization and its designs with their gallery artwork; it does not copy product photos, placements, orders, or IDs. The server validates the optional template ID belongs to the target season. Creation requires name (trimmed, 1–60 characters), description (trimmed, up to 160), nonnegative integer price cents, colors, and ordered sizes. The API still accepts an optional `cut`, which defaults to `classic` and is no longer shown. For a type with artwork the item gets the designs given (names unique per item, ignoring case and spaces; artwork must be in the gallery), or one empty design named “Main design” when none are given; for a type without artwork the design list must be empty. The UI parses USD without floating-point rounding. Sizes are sent as `{label, priceCents}` objects (null price uses the default); the API also still accepts a label alone, which takes a matching template size's own price when Start from is used. Sizes are trimmed and deduplicated ignoring case/Unicode/extra whitespace while retaining the first label and order; labels such as Youth S and 4XL are allowed. Blank labels from UI separators are ignored; the resulting list must be nonempty. Direct API input cannot contain blank labels.

Manage merchandise has no Save buttons: every field saves when it is left (text and numbers on blur or Enter, menus and checkboxes as soon as they change), one save at a time, and the dialog shows “Saving…” then “All changes saved”. Done and × wait for pending saves before closing. It contains the type (only types with the same artwork setting are offered); description; manufacturer URL; optional product code (the manufacturer’s SKU or style number, admin-only and shown in the Manufacturer ordering CSV); personalization; **Sizes and prices**, with the item's default price and one row per size (name, own price, Use default, Remove). A blank size price follows the default. + Add size adds a size named like “Size 4”. A size used by any order, including cancelled orders, shows “In orders” and cannot be removed, and at least one size is kept; **Colors and product photos**, where each color's name and swatch save on blur, + Add color adds and saves a new color at once, Remove color (with confirmation) deletes an unordered color with its photos while keeping at least one, and each color's Front/Back photo uploads, replaces or removes immediately; a Designs section when the type supports artwork, where each design's name and Front/Back artwork save immediately, + Add design adds one, and Remove design (with confirmation) deletes an unordered design while keeping at least one; Done; and named Delete merchandise confirmation. Save failures remain visible inside the modal.

## Merchandise types, artwork and personalization

Merchandise types (for example T-shirt, Pajamas, Water bottle) apply to every season. The Merchandise types dialog lists them with their artwork setting and item counts. Admins add, rename and edit types there. Each type has a Supports artwork setting (default on). Once any item in any season uses a type, its artwork setting is locked, so items and past orders never change between having and not having artwork. A type in use cannot be deleted, and the last type cannot be deleted. The migration `20261217190000_merch_types_personalization` creates the T-shirt type (`00000000-0000-4000-8000-000000000001`), which is also the database default for `MerchandiseStyle.typeId`.

Items of a type without artwork have no designs or placements. Members order them without choosing a design, order lines store a null `designId` and empty `designName`, and publishing does not ask for artwork for them. The bag, orders, emails and CSVs leave the artwork out for those lines. Season copies keep each item's type and personalization, and copy designs only for types with artwork.

Personalization is set on each item, not on its type. An item with personalization has a field label (up to 40 characters), a character limit (1–200) and a required flag. Members see the field on that item's shop card and the text is saved on each order line (see `ORDERS.md`). Saving an item increments its season's version, so open bags are checked again at checkout. A bag line whose text no longer fits the item's rules is removed on that check. The migration `20261217210000_item_personalization_type_artwork` copied each type's former personalization settings onto its items and turned artwork on for every existing type.

There are no placeholder shapes: a color without a product photo previews as a plain “No product photo” panel, and the season can't be published until every color has a front photo (see `ARTWORK.md`). Use the size “One size” for items without sizes. Each size may have its own price (`StyleSize.priceCents`); null uses the item's `unitPriceCents`. Start from copies a template size's own price to a size with the same name, and copying a season copies size prices.

## Integrity and transactions

All service entry points require an admin actor; every API endpoint additionally checks the genuine session and, for mutations, same origin and session-bound CSRF. Unknown fields are rejected. Strict UUID, version, price, name, and six-digit hex validation precedes writes. Hex values are stored uppercase. Requests are limited to 32 KiB; color/size/set arrays are capped at 100 entries.

Color identities never shift when edited or reordered. Names are unique within the style after Unicode normalization, trimming, whitespace normalization, and case folding. Each existing ID must belong to that style and appear only once. Color renames/swaps use temporary normalized names inside the transaction before applying the final names, avoiding transient uniqueness failures. Display positions are explicit.

A style always retains at least one color and size, and at least one artwork association when its type supports artwork. A removed color referenced by any order line, including cancelled orders, is protected. The UI disables its Remove button and explains why. A removed unused color cascades only its own scoped photo/placement records; shared/all-color rows and other colors remain intact. Shared asset rows/files are retained until the Stage 6 unreferenced-asset cleanup can safely remove them.

An artwork association may be removed from current availability without altering historical ordered variants or deleting the season set. At least one same-season set must remain. Changed availability returns removed set IDs for unsent bag invalidation. Adding styles or offered sets in a published season runs the shared publication-readiness check inside the write transaction; incomplete front/back sets cannot become offered. Deleting the last style in a published season is blocked. Drafts remain editable with missing artwork.

A style used by any order, including cancelled orders, cannot be deleted. Unused style deletion cascades its colors, sizes, photos, placements, and associations while preserving shared season artwork and other styles. Historical order lines retain their price, style/set names, color name/hex, and size label. Current price/color edits never rewrite snapshots. No legacy browser/mockup order import is supported.

All mutations use serialized SQLite transactions and expected style versions. A successful edit increments the style version and its parent season version; creating/deleting styles increments the season version. Stale updates return 409, and failed changes roll back completely. Consumers must use the returned style version for their next immediate save and refresh season summaries/settings versions.

## Endpoints

All endpoints use the Node runtime, dynamic handlers, and `Cache-Control: no-store`.

| Endpoint | Method | Contract |
| --- | --- | --- |
| `/api/admin/seasons/:id/catalog` | GET | Styles with their designs, ordered color IDs and ordered design IDs |
| `/api/admin/seasons/:id/catalog` | POST | CreateStyleInput including typeId, designs: [{name, frontArtworkId, backArtworkId}] and the personalization fields; returns the new item |
| `/api/admin/styles/:id/price` | PATCH | expectedVersion, unitPriceCents (the default price) |
| `/api/admin/styles/:id/sizes` | PATCH | expectedVersion, sizes: [{id?, label, priceCents or null}] in display order |
| `/api/admin/styles/:id/colors` | PATCH | expectedVersion, colors: [{id?, name, hex}] |
| `/api/admin/styles/:id/designs` | POST | expectedVersion (item), name, frontArtworkId, backArtworkId; returns the item (refused for types without artwork) |
| `/api/admin/designs/:id` | PATCH | expectedVersion (design), name, frontArtworkId, backArtworkId; returns the item |
| `/api/admin/designs/:id` | DELETE | expectedVersion (design); refused for the last design or a design used by any order; returns the item with removedDesignIds |
| `/api/admin/styles/:id` | PATCH | expectedVersion, description, manufacturerUrl, productCode?, typeId?, cut?, personalizable?, personalizationLabel?, personalizationMaxLength?, personalizationRequired? |
| `/api/admin/styles/:id` | DELETE | expectedVersion; returns deletedStyleId |
| `/api/admin/merch-types` | GET | Merchandise types with styleCount |
| `/api/admin/merch-types` | POST | name, supportsArtwork? (default true) |
| `/api/admin/merch-types/:id` | PATCH | expectedVersion plus the POST fields |
| `/api/admin/merch-types/:id` | DELETE | expectedVersion; returns deletedTypeId |

Style responses contain stable color/size IDs and ordered artwork IDs. Color updates add `removedColorIds`; availability updates add `removedSetIds`. The browser emits `sfbb:catalog-change` with `{seasonId, styleId, removedColorIds?, removedSetIds?, deletedStyleId?}` after successful changes. Stage 8's live cart must subscribe and remove only affected unsent variants, persist the updated bag, and reset relevant previews. It must also validate persisted variants against the current catalog when loading. No production cart exists yet, so this stage establishes the event/response contract rather than inventing a second bag format.

## Verification

Real migrated SQLite integration tests cover creation/normalization, arbitrary sizes, duplicate colors, zero/fractional price boundaries, cancelled-order history, color removal and scoped dependents, name swaps, foreign/duplicate IDs, artwork availability, published readiness, unused style deletion, and competing stale writes. Browser tests cover custom/sample creation, immediate price/availability saves, last-set protection, explicit color saves/removal, unsaved-color discard, named deletion, CSRF, stale versions, and member/anonymous access rejection. The original authentication and season suites remain part of the regression run. Catalog administration is intentionally skipped on mobile.
