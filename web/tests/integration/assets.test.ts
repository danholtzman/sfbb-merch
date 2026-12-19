import { beforeEach, afterEach, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { readFile, mkdir, symlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { testDatabase, seedCatalog, lineData, productPhotos } from "../fixtures/database";
import { createAssetStore } from "../../src/features/artwork/assets";
import { createArtworkService, artworkName } from "../../src/features/artwork/service";
import { createCatalogService } from "../../src/features/catalog/service";
import { createSeasonService } from "../../src/features/seasons/service";
import type { RequestContext } from "../../src/domain/types";
const ctx: RequestContext = { actor: { role: "admin", sessionId: randomUUID() }, now: new Date("2026-10-14T12:00:00Z") };
let database: Awaited<ReturnType<typeof testDatabase>>, store: ReturnType<typeof createAssetStore>, service: ReturnType<typeof createArtworkService>;
beforeEach(async () => { database = await testDatabase(); store = createAssetStore({ client: database.client, dataDir: dirname(database.path) }); service = createArtworkService(database.client); });
afterEach(async () => { await database.close(); });
async function png(name = "../../unsafe.png") { return new File([new Uint8Array(await sharp({ create: { width: 20, height: 30, channels: 4, background: { r: 220, g: 20, b: 40, alpha: 0.5 } } }).png().toBuffer())], name, { type: "image/png" }); }
it("gallery artwork composes on its design's side and the stored PNG survives a reopened asset service with transparency", async () => {
 const c = await seedCatalog(database.client), front = await store.storeImage(ctx, await png(), "artwork"), back = await store.storeImage(ctx, await png(), "artwork");
 const frontArt = await service.addArtwork(ctx, front.id, "Front logo"), backArt = await service.addArtwork(ctx, back.id, "Back logo");
 await createCatalogService(database.client).updateDesign(ctx, c.design.id, 1, { name: "Season artwork", frontArtworkId: frontArt.id, backArtworkId: backArt.id });
 expect(await service.getCompositeSpec(c.style.id, c.design.id, c.color.id, "front")).toMatchObject({ artworkUrl: front.url });
 expect(await service.getCompositeSpec(c.style.id, c.design.id, c.color.id, "back")).toMatchObject({ artworkUrl: back.url });
 expect(await service.getCompositeSpec(c.style.id, null, c.color.id, "front")).toMatchObject({ artworkUrl: null });
 const reopened = createAssetStore({ client: database.client, dataDir: dirname(database.path) });
 const bytes = (await reopened.readAsset(front.id)).bytes;
 expect((await sharp(bytes).metadata()).hasAlpha).toBe(true);
 expect((await sharp(bytes).raw().toBuffer())[3]).toBeGreaterThan(0);
 expect(front.url).toBe(`/api/assets/${front.id}`);
 const record = await database.client.asset.findUniqueOrThrow({ where: { id: front.id } });
 expect(record.storageKey).toMatch(/^[a-f0-9-]+\.png$/);
 expect(await readFile(join(dirname(database.path), "assets", record.storageKey))).toEqual(bytes);
});
it("fake_png_and_over_8mb_rejected; wrong artwork format rejected", async () => {
 await expect(store.storeImage(ctx, new File(["not an image"], "fake.png", { type: "image/png" }), "artwork")).rejects.toMatchObject({ status: 422 });
 await expect(store.storeImage(ctx, new File([new Uint8Array(8 * 1024 * 1024 + 1)], "big.png", { type: "image/png" }), "artwork")).rejects.toMatchObject({ status: 422 });
 const jpeg = await sharp({ create: { width: 20, height: 20, channels: 3, background: "white" } }).jpeg().toBuffer();
 await expect(store.storeImage(ctx, new File([new Uint8Array(jpeg)], "fake.png", { type: "image/png" }), "artwork")).rejects.toMatchObject({ status: 422 });
 expect((await store.storeImage(ctx, new File([new Uint8Array(jpeg)], "blank.jpg", { type: "image/jpeg" }), "blank")).mime).toBe("image/jpeg");
});
it("decode_pixel_limit_rejected", async () => {
 const bytes = await sharp({ create: { width: 7000, height: 6000, channels: 3, background: "white" } }).png().toBuffer();
 await expect(store.storeImage(ctx, new File([new Uint8Array(bytes)], "pixels.png", { type: "image/png" }), "artwork")).rejects.toMatchObject({ status: 422 });
});
it("write_failure_retains_previous_image and storage symlinks cannot escape the asset directory", async () => {
 const c = await seedCatalog(database.client), original = await store.storeImage(ctx, await png(), "artwork");
 const gallery = await service.addArtwork(ctx, original.id, "Original");
 await database.client.design.update({ where: { id: c.design.id }, data: { frontArtworkId: gallery.id } });
 const failing = createAssetStore({ client: database.client, dataDir: dirname(database.path), promote: async () => { throw new Error("Disk full"); } });
 await expect(failing.storeImage(ctx, await png(), "artwork")).rejects.toMatchObject({ status: 503 });
 expect((await database.client.design.findUniqueOrThrow({ where: { id: c.design.id } })).frontArtworkId).toBe(gallery.id);
 expect(await database.client.artwork.count()).toBe(1);
 const nested = join(dirname(database.path), "nested"); await mkdir(nested); await symlink(dirname(database.path), join(nested, "assets"));
 await expect(createAssetStore({ client: database.client, dataDir: nested }).storeImage(ctx, await png(), "artwork")).rejects.toMatchObject({ status: 503 });
});
it("other_style_or_color_is_unchanged and color-specific placement/blank overrides shared then default", async () => {
 const c = await seedCatalog(database.client), other = await seedCatalog(database.client), asset = await store.storeImage(ctx, await png(), "blank");
 await service.setBlankPhoto(ctx, c.style.id, null, "front", asset.id);
 await service.savePlacement(ctx, c.style.id, c.design.id, "front", null, { x: 45, y: 40, width: 20, rotation: 5 });
 expect(await service.getCompositeSpec(c.style.id, c.design.id, c.color.id, "front")).toMatchObject({ blankUrl: asset.url, artworkUrl: null, placement: { x: 45, rotation: 5 } });
 await service.setBlankPhoto(ctx, c.style.id, c.color.id, "back", asset.id);
 await service.savePlacement(ctx, c.style.id, c.design.id, "front", c.color.id, { x: 60, y: 55, width: 30, rotation: 10 });
 expect((await service.getCompositeSpec(c.style.id, c.design.id, c.color.id, "front")).placement.x).toBe(60);
 expect(await service.getCompositeSpec(other.style.id, other.design.id, other.color.id, "front")).toMatchObject({ blankUrl: null, artworkUrl: null, placement: { x: 50, y: 47.7, width: 25, rotation: 0 } });
 expect((await service.getCompositeSpec(c.style.id, c.design.id, c.color.id, "back")).artworkUrl).toBeNull();
 await expect(service.setBlankPhoto(ctx, c.style.id, other.color.id, "front", asset.id)).rejects.toMatchObject({ status: 422 });
 await expect(service.savePlacement(ctx, c.style.id, other.design.id, "front", null, { x: 50, y: 50, width: 25, rotation: 0 })).rejects.toMatchObject({ status: 422 });
});
it("gallery artwork is shared across a season copy and survives deleting the copy", async () => {
 const c = await seedCatalog(database.client), asset = await store.storeImage(ctx, await png(), "artwork"), gallery = await service.addArtwork(ctx, asset.id, "Logo");
 await database.client.design.update({ where: { id: c.design.id }, data: { frontArtworkId: gallery.id } });
 await database.client.order.create({ data: { seasonId: c.season.id, code: "ABC123", fullName: "Cancelled", cancelled: true, lines: { create: lineData(c) } } });
 const copy = await createSeasonService(database.client).createSeason(ctx, { name: "Copy", opensOn: "2027-01-01", closesOn: "2027-01-31", announcement: "", copyFromSeasonId: c.season.id, reuseArtwork: true });
 expect((await service.listArtwork(ctx))[0].usage.map(u => u.seasonName).sort()).toEqual(["Copy", "Test season"]);
 await createSeasonService(database.client).deleteSeason(ctx, copy.id, 1);
 expect((await service.listArtwork(ctx))[0].usage).toHaveLength(1);
 expect((await store.readAsset(asset.id)).bytes.length).toBeGreaterThan(0);
});
it("adds, lists, renames and deletes gallery artwork, clearing it from designs", async () => {
 const c = await seedCatalog(database.client), asset = await store.storeImage(ctx, await png(), "artwork"), blank = await store.storeImage(ctx, await png("blank.png"), "blank");
 await expect(service.addArtwork({ ...ctx, actor: { ...ctx.actor, role: "member" } }, asset.id, "Logo")).rejects.toMatchObject({ status: 403 });
 await expect(service.addArtwork(ctx, randomUUID(), "Missing")).rejects.toMatchObject({ status: 422 });
 await expect(service.addArtwork(ctx, asset.id, " ")).rejects.toMatchObject({ status: 422 });
 const gallery = await service.addArtwork(ctx, asset.id, " Logo ");
 expect(gallery).toMatchObject({ name: "Logo", assetId: asset.id, url: asset.url, width: 20, height: 30, usage: [] });
 await expect(service.addArtwork(ctx, asset.id, "Duplicate")).rejects.toThrow();
 expect(blank.mime).toBe("image/png");
 await database.client.design.update({ where: { id: c.design.id }, data: { frontArtworkId: gallery.id, backArtworkId: gallery.id } });
 await service.savePlacement(ctx, c.style.id, c.design.id, "front", null, { x: 50, y: 50, width: 30, rotation: 0 });
 expect((await service.listArtwork(ctx))).toMatchObject([{ id: gallery.id, usage: [{ styleName: "Classic Tee", designName: "Season artwork", side: "front", published: false }, { side: "back" }] }]);
 expect(await service.renameArtwork(ctx, gallery.id, "Band logo")).toMatchObject({ name: "Band logo" });
 expect(await service.deleteArtwork(ctx, gallery.id)).toEqual({ deletedArtworkId: gallery.id, designIds: [c.design.id] });
 expect(await database.client.design.findUniqueOrThrow({ where: { id: c.design.id } })).toMatchObject({ frontArtworkId: null, backArtworkId: null, version: 3 });
 expect(await database.client.placement.count()).toBe(1);
 expect(await database.client.asset.count()).toBe(2);
 expect(await service.listArtwork(ctx)).toEqual([]);
 await expect(service.deleteArtwork(ctx, gallery.id)).rejects.toMatchObject({ status: 404 });
});
it("published seasons keep their front artwork but may lose back artwork", async () => {
 const c = await seedCatalog(database.client), front = await service.addArtwork(ctx, (await store.storeImage(ctx, await png(), "artwork")).id, "Front"), back = await service.addArtwork(ctx, (await store.storeImage(ctx, await png(), "artwork")).id, "Back");
 await database.client.design.update({ where: { id: c.design.id }, data: { frontArtworkId: front.id, backArtworkId: back.id } });
 await productPhotos(database.client, c.style.id);
 await createSeasonService(database.client).publishSeason(ctx, c.season.id, 1);
 await expect(service.deleteArtwork(ctx, front.id)).rejects.toMatchObject({ code: "ARTWORK_IN_USE", status: 409 });
 await expect(service.deleteArtwork({ ...ctx, actor: { ...ctx.actor, role: "member" } }, back.id)).rejects.toMatchObject({ status: 403 });
 await service.deleteArtwork(ctx, back.id);
 expect(await database.client.design.findUniqueOrThrow({ where: { id: c.design.id } })).toMatchObject({ frontArtworkId: front.id, backArtworkId: null });
 expect((await database.client.season.findUniqueOrThrow({ where: { id: c.season.id } })).lifecycle).toBe("PUBLISHED");
 expect((await service.getCompositeSpec(c.style.id, c.design.id, c.color.id, "back")).artworkUrl).toBeNull();
});
it("names gallery uploads from the file name without its extension or control characters", () => {
 expect(artworkName("Band_logo 2027.png")).toBe("Band logo 2027");
 expect(artworkName("\u0000.png")).toBe("Artwork");
 expect(artworkName(`${"x".repeat(80)}.png`)).toHaveLength(60);
});

it("placement editor reads shared/override versions per side and rejects stale scoped saves", async () => {
 const c = await seedCatalog(database.client);
 await service.savePlacement(ctx,c.style.id,c.design.id,"front",null,{x:40,y:40,width:20,rotation:10});
 await service.savePlacement(ctx,c.style.id,c.design.id,"front",c.color.id,{x:60,y:60,width:30,rotation:-10});
 const editor=await service.getPlacementEditor(ctx,c.style.id,c.design.id,c.color.id,"front");
 expect(editor).toMatchObject({spec:{placement:{x:60}},shared:{version:1,values:{x:40}},override:{version:1,values:{x:60}}});
 expect(await service.getPlacementEditor(ctx,c.style.id,c.design.id,c.color.id,"back")).toMatchObject({shared:null,override:null,spec:{placement:{x:50,y:47.7}}});
 await expect(service.getPlacementEditor({...ctx,actor:{...ctx.actor,role:"member"}},c.style.id,c.design.id,c.color.id,"front")).rejects.toMatchObject({status:403});
 await service.savePlacement(ctx,c.style.id,c.design.id,"front",null,{x:45,y:40,width:20,rotation:10},1);
 await expect(service.savePlacement(ctx,c.style.id,c.design.id,"front",null,{x:90,y:40,width:20,rotation:10},1)).rejects.toMatchObject({code:"STALE_VERSION",status:409});
 await expect(service.savePlacement(ctx,c.style.id,c.design.id,"front",null,{x:90,y:40,width:20,rotation:10},null)).rejects.toMatchObject({code:"STALE_VERSION",status:409});
 expect((await service.getPlacementEditor(ctx,c.style.id,c.design.id,c.color.id,"front")).shared?.values.x).toBe(45);
});
it("applies one placement to every design of the merchandise for that side and scope only", async () => {
 const c = await seedCatalog(database.client), other = await seedCatalog(database.client), values={x:30,y:35,width:40,rotation:5};
 const second = await database.client.design.create({ data: { styleId: c.style.id, name: "Encore", normalizedName: "encore" } });
 await service.savePlacement(ctx,c.style.id,second.id,"front",c.color.id,{x:70,y:70,width:20,rotation:0});
 await service.savePlacement(ctx,c.style.id,c.design.id,"front",null,values,null,true);
 for (const id of [c.design.id, second.id]) expect((await service.getPlacementEditor(ctx,c.style.id,id,c.color.id,"front")).shared?.values).toEqual(values);
 // A color-specific override on another design is kept; the back side and other merchandise are untouched.
 expect((await service.getCompositeSpec(c.style.id,second.id,c.color.id,"front")).placement.x).toBe(70);
 expect((await service.getCompositeSpec(c.style.id,second.id,c.color.id,"back")).placement.x).toBe(50);
 expect((await service.getCompositeSpec(other.style.id,other.design.id,other.color.id,"front")).placement.x).toBe(50);
 await service.savePlacement(ctx,c.style.id,second.id,"front",c.color.id,{...values,x:20},undefined,true);
 for (const id of [c.design.id, second.id]) expect((await service.getCompositeSpec(c.style.id,id,c.color.id,"front")).placement.x).toBe(20);
});
it("stale placement writes leave the last saved scoped geometry intact", async () => {
 const c = await seedCatalog(database.client), values={x:40,y:40,width:20,rotation:0};
 await service.savePlacement(ctx,c.style.id,c.design.id,"front",null,values);
 await expect(service.savePlacement(ctx,c.style.id,c.design.id,"front",null,{...values,x:90},99)).rejects.toMatchObject({code:"STALE_VERSION",status:409});
 expect((await service.getCompositeSpec(c.style.id,c.design.id,c.color.id,"front")).placement.x).toBe(40);
});
it("serves a smaller WebP preview that keeps transparency, while the original stays at full resolution", async () => {
 const large = new File([new Uint8Array(await sharp({ create: { width: 3000, height: 2000, channels: 4, background: { r: 10, g: 120, b: 200, alpha: 0.5 } } }).png().toBuffer())], "large.png", { type: "image/png" });
 const asset = await store.storeImage(ctx, large, "artwork"), preview = await store.readPreview(asset.id), metadata = await sharp(preview.bytes).metadata();
 expect(preview.mime).toBe("image/webp");
 expect([metadata.format, metadata.width, metadata.height, metadata.hasAlpha]).toEqual(["webp", 1200, 800, true]);
 expect((await sharp((await store.readAsset(asset.id)).bytes).metadata()).width).toBe(3000);
 // The copy is kept, so later requests read it instead of rendering again.
 expect(await readFile(join(dirname(database.path), "assets", "previews", `${asset.id}.webp`))).toEqual(preview.bytes);
 expect((await store.readPreview(asset.id)).bytes).toEqual(preview.bytes);
 await expect(store.readPreview(randomUUID())).rejects.toMatchObject({ status: 404 });
});
