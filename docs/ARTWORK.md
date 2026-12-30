# Artwork, image storage, and composition

Stage 6 implemented artwork storage, blank-shirt photos, authenticated image delivery, and one shared compositor. Stage 10 adds the [placement editor](PLACEMENT-EDITOR.md); member cards/bags and the editor use the same renderer. Artwork sets were later replaced by a shared artwork gallery and per-item designs.

## Admin controls

### Artwork gallery

The admin **Artwork** tab is the gallery: every artwork PNG uploaded, shared by all seasons. It has an **Upload artwork** button (one or more transparent PNGs, up to 8 MB each) and thumbnails grouped by season. An artwork belongs to every season whose items use it in a design (front or back). **Not used yet** comes first, since new uploads land there; then one section per season, newest first, with the season's status badge and artwork count. Artwork used in several seasons appears in each, and its card names the other seasons. Closed and archived seasons start collapsed; any section header opens or closes it. A **Show:** row of chips narrows the page to one group. Each card has its name, how many of that season's items use it, **Rename** and **Delete**. An upload is named from its file name without the extension (underscores become spaces, control characters are dropped, at most 60 characters); the file name is only a label and never reaches storage. Uploading artwork while editing merchandise adds it to the gallery too.

Delete lists every season · item · design (side) that uses the artwork and removes it from those designs, leaving that side empty. Front artwork of a design in a published season can't be deleted; choose other front artwork there first. Placements and past orders are kept. The image file stays on disk until the explicit cleanup below removes unreferenced files.

### Designs

Each item whose type supports artwork has one or more **designs**. A design has a name (unique per item, ignoring case and spaces, at most 60 characters), front artwork and optional back artwork, both picked from the gallery. Members choose a design only when an item has more than one; order lines snapshot the design name. In Add merchandise and Manage merchandise, each design shows a Front artwork and a Back artwork slot. An empty slot has **Choose artwork…**; a filled one shows the thumbnail and name with **Change…** and **Remove**. Choosing opens the **artwork chooser**, a dialog of its own so the editor stays the same size however large the gallery grows: search by name, filters **All**, **This season** (artwork used by an item in the season being edited) and **Not used yet**, sorting (Newest first or Name A–Z), 24 thumbnails at a time with **Show more**, and an **Upload new** tile that uploads a PNG into the gallery and selects it. **Use artwork** applies the selection; in Manage merchandise it saves immediately.

Every design is a **season design**, set up under Merchandise › Designs: **+ New design…** picks its front and (optional) back explicitly, with neither side filled in for you, and **Add several from gallery…** makes one design per checked artwork, with an optional artwork for the other side. Each grid column shows its design's front and back. Add merchandise and Manage merchandise only check which season designs an item offers (with **Check all** and **Uncheck all**); a season needs at least one design before merchandise with artwork can be added. The `20261221010000_every_design_is_a_season_design` migration turned designs that were added for one item into season designs, sharing one when the name and artwork match and numbering a taken name, like “Crest (2)”.

A design can be marked **Use in all seasons** in New design or Edit design. An all-seasons design has no season of its own (`SeasonDesign.seasonId` is null): it shows first in every season's Designs grid with an **All seasons** tag, including seasons created later, and each season checks which of its merchandise offers it. Its name and artwork changes apply to every item that offers it, in every season; its name can't be reused by any season. Turning it on merges other seasons' designs with the same name and artwork into it (a different design with the same name is refused). Turning it off keeps it in the season being viewed and gives every other season whose items offer it its own copy. Copying a season keeps offering all-seasons designs rather than copying them. Removing one removes it from every season, unless an order uses it.

Publishing a season requires front artwork on every design. As before, artwork can change after publication; a design whose front artwork is removed can't be ordered until it has front artwork again. Copying a season copies every item's designs by name; their gallery artwork and placements carry over only with **Also copy each design’s artwork and placements**.

### Artwork swaps by color

Some colors need other artwork, such as a dark logo on white merchandise. In Manage merchandise, each color of an item with artwork and more than one color has an **Artwork on <color>** line at the bottom of its row. **Swap artwork…** lists the artwork the item's designs use; picking one opens the artwork chooser for what to show instead on that color. Each swap shows the original artwork, an arrow and its replacement on the color's own swatch, with **Change…** and **Remove**; **+ Swap another artwork** adds more. Every change saves at once.

A swap (`ArtworkSwap`: item, color, from artwork, to artwork) applies to every design of the item, front and back: wherever a design would show the from artwork on that color, the shop card, its Front design and Back design views, zoom, order previews and the placement editor show the to artwork instead. Other colors are unchanged. Each artwork is swapped at most once per color. Removing the color, or deleting either artwork from the gallery, removes the swap. Copying a season with **Also copy each design’s artwork and placements** copies swaps too. Exports are unchanged: they list the design and color, so give the manufacturer both versions of the artwork.

The shop card's Front design and Back design views, and their zoom, size artwork by its visible part: transparent margins in the PNG are ignored, so the design spans 88% of the swatch on its longer edge and is centered. This changes only those views. The stored PNG, its placement on product photos and exports are unchanged.

Each swap can have its own placement (`SwapPlacement`: swap, side, geometry, version), such as a smaller dark logo sitting higher on white. The color's **Placement…** opens the placement editor on that color, on the first design with artwork; when that artwork is swapped there, **Apply placement to** starts at **<color>, every design showing <artwork>**. Saving there moves the swapped artwork on that color on every design of the item, and leaves other colors where they are. The color's line then says **Placement on <color>: its own**. Any color, swapped or not, can also have its own placement for every design (`ColorPlacement`: color, side, geometry, version). Each color row in Manage merchandise shows **Placement on <color>: its own** or **same as other colors**, with one **Placement…** button, which opens the editor on that color with **Apply placement to** set to **<color>, every design** (or the swap scope, above, when the color swaps that artwork). The editor's scope menu switches between them. Placement resolution on a color is: the design's own placement for that color (**<color>, only this design**), then the swap's placement, then the color's placement for every design, then the shared placement for all colors, then the default. Removing the color removes its placements; season copies that reuse artwork copy them. Changing what a swap shows keeps its placement; removing the swap removes it. Season copies that reuse artwork copy it.

### Product photos

Every color has its own unprinted product photos (PNG or JPEG), shown in that color's row under **Colors and product photos** in Add merchandise and Manage merchandise: a Front slot and a Back slot, each with **Upload photo** when empty and **Replace** / **Remove** when filled. In Manage merchandise they save immediately. There are no placeholder or sample shapes: a preview without a photo shows a plain “No product photo” panel. Publishing a season requires a front photo for every color, and a back photo for every color when any design of the item has back artwork (otherwise the back view could never show). A published season's front photos can be replaced but not removed. The service still accepts one shared photo per side (no color) as a fallback that covers every color; the UI always uploads per color.

## Validation and durable storage

Artwork accepts PNG; blanks accept PNG or JPEG. Each file is limited to 8 MiB, with a 40-million-decoded-pixel engineering limit. Both the declared MIME type and decoded format must agree. Sharp rejects malformed/truncated files and decoder-reported multiple-frame/page content, applies orientation, strips incidental metadata, re-encodes, and preserves PNG alpha and original artwork colors. Canonical output is also bounded to 8 MiB. Expensive decodes run one at a time per app process to bound Pi memory use.

Upload endpoints authenticate admin/session/origin/CSRF before reading file bytes. Multipart bodies are bounded to the file limit plus 64 KiB of envelope overhead, reject duplicate/unknown fields, and never trust an uploaded filename. API paths/versions/colors are validated before a file is stored. References are rechecked within the write transaction, including the expected style version for blank uploads.

Storage is `DATA_DIR/assets` (`/data/assets` in the production container). Generated UUID filenames have PNG/JPG extensions. A new file is written with exclusive creation and mode 0600 to a same-directory pending path, flushed, renamed atomically, and the directory is flushed before metadata is committed. Metadata stores dimensions, MIME, byte size, and SHA-256. The caller then changes its artwork/photo reference transactionally. Disk/decode/stale-reference failure retains the previous referenced image. A promoted but unattached file/asset can remain as an orphan for explicit cleanup; automatic cleanup never races a season copy or upload.

The assets directory must resolve directly under the configured data directory; symlink escapes are rejected. Reads accept only a validated asset UUID and a safe generated storage key, open without following symlinks, and verify file size/hash. Filesystem paths and original filenames never appear in public asset responses. Missing/corrupt files return 404 and previews show an unavailable/setup state. External runtime asset paths are excluded from Turbopack filesystem tracing; they belong in the persistent volume, not the image build.

## Endpoints and concurrency

| Endpoint | Method | Payload |
| --- | --- | --- |
| `/api/admin/artwork` | GET | Gallery artwork, newest first, with where each is used |
| `/api/admin/artwork` | POST | Multipart file (PNG), optional name |
| `/api/admin/artwork/:id` | PATCH | JSON name |
| `/api/admin/artwork/:id` | DELETE | Removes it from the gallery and from designs using it |
| `/api/admin/styles/:id/blank-photos/:side` | POST | Multipart file, expectedVersion, colorId |
| `/api/admin/styles/:id/blank-photos/:side` | DELETE | JSON expectedVersion, colorId (null for the shared photo) |
| `/api/admin/styles/:id/artwork-swaps` | PUT | JSON expectedVersion (item), colorId, swaps `[{ fromArtworkId, toArtworkId }]`; replaces that color's swaps; a swap that stays keeps its id and placement |
| `/api/admin/styles/:id/placements` | GET | designId, colorId, side query; admin-only spec and scoped placement versions |
| `/api/admin/styles/:id/placements` | PATCH | JSON designId, colorId (nullable), side, values, optional expectedVersion |
| `/api/assets/:id` | GET | Authenticated canonical image bytes |
| `/api/composites` | GET | styleId, designId (omitted for items without artwork), colorId, side query; CompositeSpec |

All routes are dynamic Node handlers. JSON uses no-store; image bytes use private/no-store and nosniff. Asset GET requires either shared account; draft CompositeSpec is admin-only. Mutation routes require admin and CSRF. Asset URLs are `/api/assets/<uuid>`; they are the only image URLs exposed by services.

Design changes use expected design versions and increment design/style/season versions; adding a design uses the expected item version. Deleting gallery artwork increments each affected design, item and season. Blank uploads use expected style versions and increment photo/style/season versions. Placement saving validates that the design belongs to the item, color ownership, side, and geometry, and upserts by stable shared/color scope. The editor sends the scoped expectedVersion (null when absent), rejecting stale saves transactionally. Legacy API callers omitting expectedVersion retain last-save-wins behavior. Geometry does not change order variant identity or price, and preview refresh preserves unsaved order quantities.

## Shared composition

`CompositeSpec` holds the blank URL (or null), color, artwork URL or null, side, and effective placement. `ShirtComposite.tsx` is the only renderer; `composite.ts` supplies deterministic geometry. Blank resolution is selected style/color/side, then shared style/side, then the “No product photo” panel. The stored `cut` field is no longer shown or required. Placement resolution is selected style/design/color/side, then shared style/design/side, then `(50,47.7,25,0)`.

The normalized canvas is 320 × 310. Blank images contain within the full canvas. Artwork contains within an 80 × 136 box centered at `(160,148)` before transformation. Transform is `translate(x*3.2,y*3.1) rotate(rotation) scale(width*3.2/80) translate(-160,-148)`. Numeric geometry uses the spec's ranges. Transparent PNG padding remains part of image fitting. Back composition never borrows the front PNG.

Uploads receive new immutable asset IDs. JSON/image requests do not cache stale results; changed catalog/design/style revisions reload current CompositeSpec. Member cards/bags and the editor reuse this renderer. Same-window events, same-origin BroadcastChannel notifications, and focus/visibility revalidation refresh authenticated composite data after upload/placement changes. The `sfbb:catalog-change` event carries removed design IDs; an empty styleId means the removal applies across the selected season, so cart consumers filter by removed design IDs across styles.

## Explicit cleanup

Run `npm run db:cleanup` with private DATA_DIR/DATABASE_URL for a dry run. It reports unreferenced metadata/file IDs and changes nothing. For deletion, stop the app and run `npm run db:cleanup -- --apply --app-stopped`. The migration Docker target contains the same script, so an operator can run a one-off private maintenance container against the mounted data volume after stopping the web container. Never run applying cleanup alongside uploads or another app process.

Cleanup uses a 24-hour grace period for asset metadata and orphan/pending files. It rechecks all gallery and blank-photo references inside an SQLite write transaction, preserves shared/copied assets and recent unattached uploads, and only unlinks safe regular files within the assets directory. Used assets cannot be deleted through foreign-key restrictions. Backups must include both SQLite and the assets directory (Stage 12).

## Verification

Real-file/real-DB tests cover content validation, size/pixel limits, PNG transparency, atomic failure, storage confinement, side/color/style isolation, shared assets through season copying/deletion, placement precedence, gallery add/rename/delete with design clean-up and published front protection, design rules, and the migration from artwork sets. The cleanup CLI test covers dry-run behavior, explicit offline apply, shared references, and recent upload retention. Browser coverage uploads both sides and a blank photo, checks actual preview image elements after reload, uploads, renames, picks and deletes gallery artwork, and uploads new artwork from Manage merchandise, in an isolated season. The production ARM64 smoke passed authenticated PNG/alpha reads, malformed-upload rejection, session/image persistence after an actual container restart, and maintenance-command packaging. Its credentials, container, and volume were disposable and removed afterward.
