import { beforeEach, afterEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { testDatabase, seedCatalog, galleryArtwork, lineData } from "../fixtures/database";
import { createCatalogService } from "../../src/features/catalog/service";
import { createArtworkService } from "../../src/features/artwork/service";
import { createSeasonService } from "../../src/features/seasons/service";
import { createMemberData } from "../../src/features/orders/member-data";
import { designOnColor } from "../../src/features/artwork/swaps";
import type { RequestContext } from "../../src/domain/types";
const ctx: RequestContext = { actor: { role: "admin", sessionId: randomUUID() }, now: new Date("2026-10-14T12:00:00Z") };
let database: Awaited<ReturnType<typeof testDatabase>>;
beforeEach(async () => { database = await testDatabase(); });
afterEach(async () => { await database.close(); });
/** An item in Blue and White whose design shows a light logo on the front and a light bridge on the back. */
async function setup() {
 const c = await seedCatalog(database.client), client = database.client;
 const white = await client.styleColor.create({ data: { styleId: c.style.id, name: "White", normalizedName: "white", hex: "#FFFFFF", position: 1 } });
 const light = await galleryArtwork(client, "Logo light"), dark = await galleryArtwork(client, "Logo dark"), bridge = await galleryArtwork(client, "Bridge light"), bridgeDark = await galleryArtwork(client, "Bridge dark");
 await client.design.update({ where: { id: c.design.id }, data: { frontArtworkId: light.id, backArtworkId: bridge.id } });
 return { ...c, white, light, dark, bridge, bridgeDark };
}
it("swaps artwork on one color for every design, in the catalog, composites and order previews", async () => {
 const c = await setup(), catalog = createCatalogService(database.client), artwork = createArtworkService(database.client);
 const saved = await catalog.saveArtworkSwaps(ctx, c.style.id, 1, { colorId: c.white.id, swaps: [{ fromArtworkId: c.light.id, toArtworkId: c.dark.id }] });
 expect(saved.version).toBe(2);
 expect(saved.artworkSwaps).toMatchObject([{ colorId: c.white.id, fromArtworkId: c.light.id, toArtworkId: c.dark.id, toAssetId: c.dark.assetId }]);
 expect((await artwork.getCompositeSpec(c.style.id, c.design.id, c.white.id, "front")).artworkUrl).toContain(c.dark.assetId);
 expect((await artwork.getCompositeSpec(c.style.id, c.design.id, c.white.id, "back")).artworkUrl).toContain(c.bridge.assetId);
 expect((await artwork.getCompositeSpec(c.style.id, c.design.id, c.color.id, "front")).artworkUrl).toContain(c.light.assetId);
 // The shop gets the swaps and shows the swapped design only on White.
 const design = saved.designs[0];
 expect(designOnColor(saved.artworkSwaps, design, c.white.id)).toMatchObject({ frontArtworkId: c.dark.id, frontAssetId: c.dark.assetId, backAssetId: c.bridge.assetId });
 expect(designOnColor(saved.artworkSwaps, design, c.color.id)).toBe(design);
 await database.client.season.update({ where: { id: c.season.id }, data: { lifecycle: "PUBLISHED" } });
 const member: RequestContext = { actor: { role: "member", sessionId: randomUUID() }, now: ctx.now }, data = createMemberData(database.client);
 expect((await data.shop(member)).styles[0].artworkSwaps).toHaveLength(1);
 const order = await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Pat", code: "SWAP01", lines: { create: { ...lineData(c), colorId: c.white.id, colorName: "White", colorHex: "#FFFFFF" } } }, include: { lines: true } });
 const view = { id: order.id, code: order.code, seasonId: c.season.id, fullName: "Pat", note: "", progress: "OPEN" as const, cancelled: false, version: 1, amountOwedCents: 0, lines: order.lines.map(l => ({ ...l, designName: l.designName, personalization: "" })) };
 const presented = await data.present(member, view);
 expect(presented.previews[order.lines[0].id].front.artworkUrl).toContain(c.dark.assetId);
 // Saving a color's list replaces it; removing the color removes its swaps.
 const replaced = await catalog.saveArtworkSwaps(ctx, c.style.id, saved.version, { colorId: c.white.id, swaps: [{ fromArtworkId: c.bridge.id, toArtworkId: c.bridgeDark.id }] });
 expect(replaced.artworkSwaps).toMatchObject([{ fromArtworkId: c.bridge.id, toArtworkId: c.bridgeDark.id }]);
});
it("rejects swaps to the same artwork, repeated artwork, missing artwork, other colors and stale versions", async () => {
 const c = await setup(), catalog = createCatalogService(database.client), other = await seedCatalog(database.client);
 const swap = { fromArtworkId: c.light.id, toArtworkId: c.dark.id };
 await expect(catalog.saveArtworkSwaps(ctx, c.style.id, 1, { colorId: c.white.id, swaps: [{ fromArtworkId: c.light.id, toArtworkId: c.light.id }] })).rejects.toMatchObject({ status: 422 });
 await expect(catalog.saveArtworkSwaps(ctx, c.style.id, 1, { colorId: c.white.id, swaps: [swap, { ...swap, toArtworkId: c.bridgeDark.id }] })).rejects.toMatchObject({ status: 422 });
 await expect(catalog.saveArtworkSwaps(ctx, c.style.id, 1, { colorId: c.white.id, swaps: [{ ...swap, toArtworkId: randomUUID() }] })).rejects.toMatchObject({ code: "INVALID_ARTWORK" });
 await expect(catalog.saveArtworkSwaps(ctx, c.style.id, 1, { colorId: other.color.id, swaps: [swap] })).rejects.toMatchObject({ code: "INVALID_COLOR" });
 await expect(catalog.saveArtworkSwaps(ctx, c.style.id, 7, { colorId: c.white.id, swaps: [swap] })).rejects.toMatchObject({ status: 409 });
 await expect(catalog.saveArtworkSwaps({ ...ctx, actor: { ...ctx.actor, role: "member" } }, c.style.id, 1, { colorId: c.white.id, swaps: [swap] })).rejects.toMatchObject({ status: 403 });
 expect(await database.client.artworkSwap.count()).toBe(0);
});
it("drops swaps with their color or artwork, and copies them to a new season that reuses artwork", async () => {
 const c = await setup(), catalog = createCatalogService(database.client);
 const saved = await catalog.saveArtworkSwaps(ctx, c.style.id, 1, { colorId: c.white.id, swaps: [{ fromArtworkId: c.light.id, toArtworkId: c.dark.id }, { fromArtworkId: c.bridge.id, toArtworkId: c.bridgeDark.id }] });
 const seasons = createSeasonService(database.client), input = { name: "Next", opensOn: "2027-03-01", closesOn: "2027-03-31", announcement: "", copyFromSeasonId: c.season.id };
 const reused = await seasons.createSeason(ctx, { ...input, reuseArtwork: true });
 const copy = await database.client.merchandiseStyle.findFirstOrThrow({ where: { seasonId: reused.id }, include: { colors: true, artworkSwaps: true } });
 expect(copy.artworkSwaps.map(s => [s.colorId, s.fromArtworkId, s.toArtworkId]).sort()).toEqual([[copy.colors.find(x => x.name === "White")!.id, c.light.id, c.dark.id], [copy.colors.find(x => x.name === "White")!.id, c.bridge.id, c.bridgeDark.id]].sort());
 const fresh = await seasons.createSeason(ctx, { ...input, name: "Fresh", opensOn: "2027-05-01", closesOn: "2027-05-31", reuseArtwork: false });
 expect(await database.client.artworkSwap.count({ where: { style: { seasonId: fresh.id } } })).toBe(0);
 await database.client.artwork.delete({ where: { id: c.bridgeDark.id } });
 expect(await database.client.artworkSwap.count({ where: { styleId: c.style.id } })).toBe(1);
 const edited = await catalog.saveStyleColors(ctx, c.style.id, saved.version, [{ id: c.color.id, name: "Blue", hex: "#1247ED" }]);
 expect(edited.artworkSwaps).toEqual([]);
});
it("places a swapped artwork on its color for every design, keeps it across swap edits and season copies", async () => {
 const c = await setup(), catalog = createCatalogService(database.client), artwork = createArtworkService(database.client);
 const second = await database.client.design.create({ data: { styleId: c.style.id, name: "Second", normalizedName: "second", position: 1, frontArtworkId: c.light.id } });
 await artwork.savePlacement(ctx, c.style.id, c.design.id, "front", null, { x: 50, y: 40, width: 30, rotation: 0 });
 const saved = await catalog.saveArtworkSwaps(ctx, c.style.id, 1, { colorId: c.white.id, swaps: [{ fromArtworkId: c.light.id, toArtworkId: c.dark.id }] });
 const swap = saved.artworkSwaps![0];
 expect(swap.placedSides).toEqual([]);
 const editor = await artwork.getPlacementEditor(ctx, c.style.id, c.design.id, c.white.id, "front");
 expect(editor.swap).toMatchObject({ id: swap.id, fromName: "Logo light", toName: "Logo dark", placement: null });
 expect((await artwork.getPlacementEditor(ctx, c.style.id, c.design.id, c.color.id, "front")).swap).toBeNull();
 // The swap's placement moves the dark logo on White, on every design, without moving Blue.
 const place = { x: 50, y: 30, width: 20, rotation: 0 };
 await artwork.saveSwapPlacement(ctx, c.style.id, swap.id, "front", place, null);
 for (const designId of [c.design.id, second.id]) expect((await artwork.getCompositeSpec(c.style.id, designId, c.white.id, "front")).placement).toEqual(place);
 expect((await artwork.getCompositeSpec(c.style.id, c.design.id, c.color.id, "front")).placement).toEqual({ x: 50, y: 40, width: 30, rotation: 0 });
 // Back artwork isn't swapped here, so the back keeps the shared placement.
 expect((await artwork.getCompositeSpec(c.style.id, c.design.id, c.white.id, "back")).placement).toEqual({ x: 50, y: 47.7, width: 25, rotation: 0 });
 // Stale saves are rejected; a design's own placement for the color still wins.
 await expect(artwork.saveSwapPlacement(ctx, c.style.id, swap.id, "front", place, null)).rejects.toMatchObject({ status: 409 });
 await expect(artwork.saveSwapPlacement(ctx, randomUUID(), swap.id, "front", place, 1)).rejects.toMatchObject({ status: 404 });
 await expect(artwork.saveSwapPlacement({ ...ctx, actor: { ...ctx.actor, role: "member" } }, c.style.id, swap.id, "front", place, 1)).rejects.toMatchObject({ status: 403 });
 await artwork.savePlacement(ctx, c.style.id, second.id, "front", c.white.id, { x: 60, y: 60, width: 10, rotation: 0 });
 expect((await artwork.getCompositeSpec(c.style.id, second.id, c.white.id, "front")).placement).toEqual({ x: 60, y: 60, width: 10, rotation: 0 });
 // Order previews use it too.
 await database.client.season.update({ where: { id: c.season.id }, data: { lifecycle: "PUBLISHED" } });
 const member: RequestContext = { actor: { role: "member", sessionId: randomUUID() }, now: ctx.now };
 const order = await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Pat", code: "SWAP02", lines: { create: { ...lineData(c), colorId: c.white.id, colorName: "White", colorHex: "#FFFFFF" } } }, include: { lines: true } });
 const view = { id: order.id, code: order.code, seasonId: c.season.id, fullName: "Pat", note: "", progress: "OPEN" as const, cancelled: false, version: 1, amountOwedCents: 0, lines: order.lines.map(l => ({ ...l, personalization: "" })) };
 expect((await createMemberData(database.client).present(member, view)).previews[order.lines[0].id].front.placement).toEqual(place);
 // Changing what the swap shows keeps its placement; adding another swap on the color does too.
 const changed = await catalog.saveArtworkSwaps(ctx, c.style.id, saved.version, { colorId: c.white.id, swaps: [{ fromArtworkId: c.light.id, toArtworkId: c.bridgeDark.id }, { fromArtworkId: c.bridge.id, toArtworkId: c.dark.id }] });
 expect(changed.artworkSwaps!.find(s => s.fromArtworkId === c.light.id)).toMatchObject({ id: swap.id, placedSides: ["front"] });
 // A copied season keeps the swap's placement.
 const seasons = createSeasonService(database.client);
 const next = await seasons.createSeason(ctx, { name: "Next", opensOn: "2027-03-01", closesOn: "2027-03-31", announcement: "", copyFromSeasonId: c.season.id, reuseArtwork: true });
 const copied = await database.client.swapPlacement.findMany({ where: { swap: { style: { seasonId: next.id } } } });
 expect(copied.map(p => [p.side, p.x, p.y, p.width])).toEqual([["front", 50, 30, 20]]);
 // Removing the swap removes its placement.
 await catalog.saveArtworkSwaps(ctx, c.style.id, changed.version, { colorId: c.white.id, swaps: [] });
 expect(await database.client.swapPlacement.count({ where: { swap: { styleId: c.style.id } } })).toBe(0);
});
it("gives any color its own placement for every design, below a design's own and a swap's placement", async () => {
 const c = await setup(), artwork = createArtworkService(database.client), catalog = createCatalogService(database.client);
 const second = await database.client.design.create({ data: { styleId: c.style.id, name: "Second", normalizedName: "second", position: 1, frontArtworkId: c.bridge.id } });
 await artwork.savePlacement(ctx, c.style.id, c.design.id, "front", null, { x: 50, y: 40, width: 30, rotation: 0 });
 const place = { x: 45, y: 35, width: 22, rotation: 5 };
 await artwork.saveColorPlacement(ctx, c.style.id, c.white.id, "front", place, null);
 for (const designId of [c.design.id, second.id]) expect((await artwork.getCompositeSpec(c.style.id, designId, c.white.id, "front")).placement).toEqual(place);
 expect((await artwork.getCompositeSpec(c.style.id, c.design.id, c.color.id, "front")).placement).toEqual({ x: 50, y: 40, width: 30, rotation: 0 });
 expect((await artwork.getCompositeSpec(c.style.id, c.design.id, c.white.id, "back")).placement).toEqual({ x: 50, y: 47.7, width: 25, rotation: 0 });
 expect((await artwork.getPlacementEditor(ctx, c.style.id, c.design.id, c.white.id, "front")).colorWide).toMatchObject({ version: 1, values: place });
 expect((await catalog.getStyle(ctx, c.style.id)).colorPlacements).toEqual([{ colorId: c.white.id, side: "front" }]);
 // Stale, foreign-color and member saves are rejected.
 await expect(artwork.saveColorPlacement(ctx, c.style.id, c.white.id, "front", place, null)).rejects.toMatchObject({ status: 409 });
 const other = await seedCatalog(database.client);
 await expect(artwork.saveColorPlacement(ctx, c.style.id, other.color.id, "front", place, null)).rejects.toMatchObject({ code: "INVALID_COLOR" });
 await expect(artwork.saveColorPlacement({ ...ctx, actor: { ...ctx.actor, role: "member" } }, c.style.id, c.white.id, "front", place, 1)).rejects.toMatchObject({ status: 403 });
 // A swap's placement and a design's own placement on the color win over it.
 const saved = await catalog.saveArtworkSwaps(ctx, c.style.id, 1, { colorId: c.white.id, swaps: [{ fromArtworkId: c.light.id, toArtworkId: c.dark.id }] });
 await artwork.saveSwapPlacement(ctx, c.style.id, saved.artworkSwaps![0].id, "front", { x: 50, y: 30, width: 20, rotation: 0 }, null);
 expect((await artwork.getCompositeSpec(c.style.id, c.design.id, c.white.id, "front")).placement).toEqual({ x: 50, y: 30, width: 20, rotation: 0 });
 expect((await artwork.getCompositeSpec(c.style.id, second.id, c.white.id, "front")).placement).toEqual(place);
 await artwork.savePlacement(ctx, c.style.id, second.id, "front", c.white.id, { x: 60, y: 60, width: 10, rotation: 0 });
 expect((await artwork.getCompositeSpec(c.style.id, second.id, c.white.id, "front")).placement).toEqual({ x: 60, y: 60, width: 10, rotation: 0 });
 // Order previews use it, and season copies keep it.
 await database.client.season.update({ where: { id: c.season.id }, data: { lifecycle: "PUBLISHED" } });
 const member: RequestContext = { actor: { role: "member", sessionId: randomUUID() }, now: ctx.now };
 const order = await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Pat", code: "WIDE01", lines: { create: { ...lineData(c), designId: second.id, colorId: c.white.id, colorName: "White", colorHex: "#FFFFFF" } } }, include: { lines: true } });
 await database.client.placement.deleteMany({ where: { designId: second.id, colorId: c.white.id } });
 const view = { id: order.id, code: order.code, seasonId: c.season.id, fullName: "Pat", note: "", progress: "OPEN" as const, cancelled: false, version: 1, amountOwedCents: 0, lines: order.lines.map(l => ({ ...l, personalization: "" })) };
 expect((await createMemberData(database.client).present(member, view)).previews[order.lines[0].id].front.placement).toEqual(place);
 const next = await createSeasonService(database.client).createSeason(ctx, { name: "Next", opensOn: "2027-03-01", closesOn: "2027-03-31", announcement: "", copyFromSeasonId: c.season.id, reuseArtwork: true });
 const copied = await database.client.colorPlacement.findMany({ where: { color: { style: { seasonId: next.id } } }, include: { color: true } });
 expect(copied.map(p => [p.color.name, p.side, p.x, p.y, p.width, p.rotation])).toEqual([["White", "front", 45, 35, 22, 5]]);
});
