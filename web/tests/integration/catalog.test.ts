import { beforeEach, afterEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { testDatabase, seedCatalog, lineData, galleryArtwork } from "../fixtures/database";
import { createCatalogService } from "../../src/features/catalog/service";
import type { RequestContext } from "../../src/domain/types";
const ctx: RequestContext = { actor: { role: "admin", sessionId: randomUUID() }, now: new Date("2026-10-14T12:00:00Z") };
const input = { name: "  Youth tee  ", description: " Soft cotton ", unitPriceCents: 0, cut: "classic" as const, colors: [{ name: " Band blue ", hex: "#1349df" }], sizes: [" Youth S ", "4XL", "Youth S", " 4xl ", "M"] };
let database: Awaited<ReturnType<typeof testDatabase>>;
let service: ReturnType<typeof createCatalogService>;
beforeEach(async () => { database = await testDatabase(); service = createCatalogService(database.client); });
afterEach(async () => { await database.close(); });
it("creates custom styles with trimmed names, arbitrary ordered deduplicated sizes, zero price, and one default design", async () => {
  const c = await seedCatalog(database.client);
  const style = await service.createStyle(ctx, c.season.id, input);
  expect(style).toMatchObject({ name: "Youth tee", description: "Soft cotton", unitPriceCents: 0, colors: [{ name: "Band blue", hex: "#1349DF" }] });
  expect(style.sizes.map(s => s.label)).toEqual(["Youth S", "4XL", "M"]);
  expect(style.designs).toMatchObject([{ name: "Main design", frontArtworkId: null, backArtworkId: null }]);
  await expect(service.createStyle({ ...ctx, actor: { ...ctx.actor, role: "member" } }, c.season.id, input)).rejects.toMatchObject({ status: 403 });
});
it("rejects empty colors/sizes, duplicate normalized colors, invalid hex and fractional cents", async () => {
  const c = await seedCatalog(database.client);
  for (const invalid of [ { ...input, colors: [] }, { ...input, sizes: [" "] }, { ...input, colors: [{ name: "Blue", hex: "#123456" }, { name: " blue ", hex: "#654321" }] }, { ...input, colors: [{ name: "Blue", hex: "red" }] }, { ...input, unitPriceCents: 2.5 } ]) await expect(service.createStyle(ctx, c.season.id, invalid)).rejects.toMatchObject({ status: 422 });
  expect(await database.client.merchandiseStyle.count()).toBe(1);
});
it("changes price and current colors without modifying historical snapshots, including cancelled orders", async () => {
  const c = await seedCatalog(database.client);
  await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Cancelled", code: "ABC123", cancelled: true, lines: { create: lineData(c) } } });
  const priced = await service.updateStylePrice(ctx, c.style.id, 1, 0);
  const edited = await service.saveStyleColors(ctx, c.style.id, priced.version, [{ id: c.color.id, name: " Midnight ", hex: "#000001" }]);
  expect(edited.colors[0]).toMatchObject({ id: c.color.id, name: "Midnight", hex: "#000001" });
  const line = await database.client.orderLine.findFirstOrThrow();
  expect(line).toMatchObject({ unitPriceCents: 2510, styleName: "Classic Tee", colorName: "Blue", colorHex: "#1247ED", sizeLabel: "L" });
  await expect(service.deleteStyle(ctx, c.style.id, edited.version)).rejects.toMatchObject({ code: "STYLE_IN_USE" });
  await expect(service.saveStyleColors(ctx, c.style.id, edited.version, [{ name: "Other", hex: "#FFFFFF" }])).rejects.toMatchObject({ code: "COLOR_IN_USE" });
});
it("removes only unused colors and their scoped photos/placements, retaining remaining IDs and shared assets", async () => {
  const c = await seedCatalog(database.client);
  const extra = await database.client.styleColor.create({ data: { styleId: c.style.id, name: "Black", normalizedName: "black", hex: "#000000", position: 1 } });
  const asset = await database.client.asset.create({ data: { mime: "image/png", width: 400, height: 400, byteSize: 1024, storageKey: randomUUID(), sha256: "a".repeat(64) } });
  for (const colorId of [c.color.id, extra.id, null]) {
    await database.client.blankPhoto.create({ data: { styleId: c.style.id, colorId, scopeKey: colorId ?? "all", side: "front", assetId: asset.id } });
    await database.client.placement.create({ data: { styleId: c.style.id, designId: c.design.id, colorId, scopeKey: colorId ?? "all", side: "front", x: 50, y: 50, width: 30, rotation: 0 } });
  }
  const result = await service.saveStyleColors(ctx, c.style.id, 1, [{ id: extra.id, name: "Black", hex: "#000000" }, { name: "White", hex: "#FFFFFF" }]);
  expect(result.removedColorIds).toEqual([c.color.id]);
  expect(result.colors[0]).toMatchObject({ id: extra.id, position: 0 });
  expect(await database.client.blankPhoto.count()).toBe(2);
  expect(await database.client.placement.count()).toBe(2);
  expect(await database.client.asset.count()).toBe(1);
});
it("saves color renames/swaps atomically and rejects foreign/duplicate IDs and last-color removal", async () => {
  const c = await seedCatalog(database.client);
  const other = await seedCatalog(database.client);
  const added = await service.saveStyleColors(ctx, c.style.id, 1, [{ id: c.color.id, name: "Blue", hex: "#1247ED" }, { name: "Black", hex: "#000000" }]);
  const black = added.colors[1];
  const swapped = await service.saveStyleColors(ctx, c.style.id, added.version, [{ id: c.color.id, name: "Black", hex: "#000000" }, { id: black.id, name: "Blue", hex: "#1247ED" }]);
  expect(swapped.colors.map(c => c.name)).toEqual(["Black", "Blue"]);
  for (const colors of [[], [{ id: other.color.id, name: "Other", hex: "#000000" }], [{ id: black.id, name: "A", hex: "#000000" }, { id: black.id, name: "B", hex: "#111111" }]]) await expect(service.saveStyleColors(ctx, c.style.id, swapped.version, colors)).rejects.toMatchObject({ status: 422 });
  expect((await database.client.styleColor.findMany({ where: { styleId: c.style.id }, orderBy: { position: "asc" } })).map(c => c.name)).toEqual(["Black", "Blue"]);
});
it("adds, edits and removes designs with gallery artwork; protects ordered designs and the last design", async () => {
  const c = await seedCatalog(database.client), logo = await galleryArtwork(database.client, "Logo"), script = await galleryArtwork(database.client, "Script");
  const added = await service.createDesign(ctx, c.style.id, 1, { name: " Encore ", frontArtworkId: logo.id, backArtworkId: null });
  expect(added.designs).toMatchObject([{ id: c.design.id, name: "Season artwork" }, { name: "Encore", frontArtworkId: logo.id, frontAssetId: logo.assetId, backArtworkId: null }]);
  await expect(service.createDesign(ctx, c.style.id, added.version, { name: "encore", frontArtworkId: null, backArtworkId: null })).rejects.toMatchObject({ status: 422 });
  await expect(service.createDesign(ctx, c.style.id, added.version, { name: "Other", frontArtworkId: randomUUID(), backArtworkId: null })).rejects.toMatchObject({ code: "INVALID_ARTWORK" });
  await expect(service.createDesign(ctx, c.style.id, 1, { name: "Stale", frontArtworkId: null, backArtworkId: null })).rejects.toMatchObject({ code: "STALE_VERSION" });
  const encore = added.designs[1];
  const edited = await service.updateDesign(ctx, encore.id, encore.version, { name: "Encore tour", frontArtworkId: script.id, backArtworkId: logo.id });
  expect(edited.designs[1]).toMatchObject({ name: "Encore tour", frontArtworkId: script.id, backArtworkId: logo.id, version: 2 });
  await expect(service.updateDesign(ctx, encore.id, encore.version, { name: "Stale", frontArtworkId: null, backArtworkId: null })).rejects.toMatchObject({ code: "STALE_VERSION" });
  await expect(service.updateDesign(ctx, encore.id, 2, { name: "Season artwork", frontArtworkId: null, backArtworkId: null })).rejects.toMatchObject({ status: 422 });
  await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Member", code: "ABC123", lines: { create: lineData(c) } } });
  expect((await service.getCatalog(ctx, c.season.id)).styles[0].orderedDesignIds).toEqual([c.design.id]);
  await expect(service.deleteDesign(ctx, c.design.id, 1)).rejects.toMatchObject({ code: "DESIGN_IN_USE" });
  await database.client.placement.create({ data: { styleId: c.style.id, designId: encore.id, side: "front", scopeKey: "all", x: 50, y: 50, width: 30, rotation: 0 } });
  const removed = await service.deleteDesign(ctx, encore.id, 2);
  expect(removed.removedDesignIds).toEqual([encore.id]);
  expect(removed.designs.map(d => d.id)).toEqual([c.design.id]);
  expect(await database.client.placement.count()).toBe(0);
  expect(await database.client.artwork.count()).toBe(2);
  await database.client.orderLine.deleteMany(); await database.client.order.deleteMany();
  await expect(service.deleteDesign(ctx, c.design.id, 1)).rejects.toMatchObject({ code: "LAST_DESIGN" });
  expect(await database.client.orderLine.count()).toBe(0);
});
it("lets published seasons add designs and change artwork, like before", async () => {
  const c = await seedCatalog(database.client), logo = await galleryArtwork(database.client);
  await database.client.design.update({ where: { id: c.design.id }, data: { frontArtworkId: logo.id } });
  await database.client.season.update({ where: { id: c.season.id }, data: { lifecycle: "PUBLISHED" } });
  const style = await service.createDesign(ctx, c.style.id, 1, { name: "Encore", frontArtworkId: null, backArtworkId: null });
  const encore = style.designs[1];
  expect(await service.updateDesign(ctx, encore.id, encore.version, { name: "Encore", frontArtworkId: logo.id, backArtworkId: logo.id })).toMatchObject({ designs: [{}, { frontArtworkId: logo.id, backArtworkId: logo.id }] });
});
it("protects the last published style", async () => {
  const c = await seedCatalog(database.client), logo = await galleryArtwork(database.client);
  await database.client.design.update({ where: { id: c.design.id }, data: { frontArtworkId: logo.id } });
  await database.client.season.update({ where: { id: c.season.id }, data: { lifecycle: "PUBLISHED" } });
  const added=await service.createStyle(ctx, c.season.id, { ...input, designs: [{ name: "Main", frontArtworkId: logo.id, backArtworkId: null }] });
  await service.deleteStyle(ctx,added.id,added.version);
  await expect(service.deleteStyle(ctx, c.style.id, 1)).rejects.toMatchObject({ code: "LAST_PUBLISHED_STYLE" });
});
it("deletes unused styles and dependents while retaining artwork and other styles", async () => {
  const c = await seedCatalog(database.client);
  const added = await service.createStyle(ctx, c.season.id, input);
  await service.deleteStyle(ctx, added.id, added.version);
  expect(await database.client.merchandiseStyle.count()).toBe(1);
  expect(await database.client.styleColor.count()).toBe(1);
  expect(await database.client.design.count()).toBe(1);
});
it("rejects stale writes and serializes competing color changes", async () => {
  const c = await seedCatalog(database.client);
  const results = await Promise.allSettled([service.updateStylePrice(ctx, c.style.id, 1, 100), service.saveStyleColors(ctx, c.style.id, 1, [{ id: c.color.id, name: "New", hex: "#000000" }])]);
  expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
  expect(results.find(r => r.status === "rejected")).toMatchObject({ reason: { code: "STALE_VERSION" } });
});

it("persists an optional manufacturer URL and rejects unsafe links", async () => {
 const c = await seedCatalog(database.client);
 const style = await service.createStyle(ctx, c.season.id, { ...input, manufacturerUrl: " https://example.com/shirts?fit=classic " });
 expect(style).toMatchObject({ manufacturerUrl: "https://example.com/shirts?fit=classic" });
 expect((await service.getCatalog(ctx, c.season.id)).styles.find(s => s.id === style.id)).toMatchObject({ manufacturerUrl: "https://example.com/shirts?fit=classic" });
 for (const manufacturerUrl of ["javascript:alert(1)", "ftp://example.com", "not a URL"]) await expect(service.createStyle(ctx, c.season.id, { ...input, manufacturerUrl })).rejects.toMatchObject({ status: 422 });
 expect(await service.createStyle(ctx, c.season.id, input)).toMatchObject({ manufacturerUrl: "" });
 expect(await service.createStyle(ctx, c.season.id, { ...input, name: "Coded tee", productCode: " G500 " })).toMatchObject({ productCode: "G500" });
 expect(await service.createStyle(ctx, c.season.id, { ...input, name: "Uncoded tee" })).toMatchObject({ productCode: "" });
 await expect(service.createStyle(ctx, c.season.id, { ...input, name: "Long code", productCode: "x".repeat(61) })).rejects.toMatchObject({ status: 422 });
});

it("edits and clears manufacturer details with administrator and version checks", async () => {
 const c = await seedCatalog(database.client);
 const details = { description: " Updated cotton ", manufacturerUrl: "https://example.com/tee" };
 const updated = await service.updateStyleDetails(ctx, c.style.id, 1, details);
 expect(updated).toMatchObject({ description: "Updated cotton", manufacturerUrl: details.manufacturerUrl, version: 2 });
 await expect(service.updateStyleDetails(ctx, c.style.id, 1, details)).rejects.toMatchObject({ code: "STALE_VERSION" });
 await expect(service.updateStyleDetails({ ...ctx, actor: { ...ctx.actor, role: "member" } }, c.style.id, 2, details)).rejects.toMatchObject({ status: 403 });
 await expect(service.updateStyleDetails(ctx, c.style.id, 2, { ...details, manufacturerUrl: "javascript:alert(1)" })).rejects.toMatchObject({ status: 422 });
 expect(await service.updateStyleDetails(ctx, c.style.id, 2, { description: updated.description, manufacturerUrl: " " })).toMatchObject({ manufacturerUrl: "", version: 3 });
 expect(await service.updateStyleDetails(ctx, c.style.id, 3, { description: updated.description, manufacturerUrl: "", productCode: " PC54 " })).toMatchObject({ productCode: "PC54", version: 4 });
 expect(await service.updateStyleDetails(ctx, c.style.id, 4, { description: updated.description, manufacturerUrl: "" })).toMatchObject({ productCode: "PC54", version: 5 });
 expect(await service.updateStyleDetails(ctx, c.style.id, 5, { name: " Renamed tee ", description: updated.description, manufacturerUrl: "" })).toMatchObject({ name: "Renamed tee", version: 6 });
 await expect(service.updateStyleDetails(ctx, c.style.id, 6, { name: " ", description: updated.description, manufacturerUrl: "" })).rejects.toMatchObject({ status: 422 });
 expect(await service.updateStyleDetails(ctx, c.style.id, 6, { description: updated.description, manufacturerUrl: "" })).toMatchObject({ name: "Renamed tee", version: 7 });
});
it("creates designs with gallery artwork and per-color photos together, rejecting invalid drafts atomically", async()=>{
 const c=await seedCatalog(database.client),logo=await galleryArtwork(database.client);
 const asset=await database.client.asset.create({data:{mime:"image/jpeg",width:100,height:100,byteSize:1024,storageKey:randomUUID(),sha256:"a".repeat(64)}});
 const raw={...input,designs:[{name:"Gold",frontArtworkId:logo.id,backArtworkId:null},{name:"Script",frontArtworkId:null,backArtworkId:logo.id}],blankPhotos:[{colorPosition:0,side:"front",assetId:asset.id}]};
 const style=await service.createStyle(ctx,c.season.id,raw);
 expect(style.designs).toMatchObject([{name:"Gold",frontArtworkId:logo.id,position:0},{name:"Script",backArtworkId:logo.id,position:1}]);
 expect(await database.client.blankPhoto.findMany({where:{styleId:style.id}})).toMatchObject([{colorId:style.colors[0].id,scopeKey:style.colors[0].id,side:"front",assetId:asset.id}]);
 const count=await database.client.merchandiseStyle.count();
 for(const invalid of [{...raw,designs:[{name:"Gold",frontArtworkId:randomUUID(),backArtworkId:null}]},{...raw,designs:[{name:"Gold",frontArtworkId:null,backArtworkId:null},{name:" gold ",frontArtworkId:null,backArtworkId:null}]},{...raw,designs:[{name:" ",frontArtworkId:null,backArtworkId:null}]},{...raw,blankPhotos:[{...raw.blankPhotos[0],colorPosition:1}]},{...raw,blankPhotos:[{...raw.blankPhotos[0],assetId:randomUUID()}]},{...raw,blankPhotos:[...raw.blankPhotos,...raw.blankPhotos]}]) await expect(service.createStyle(ctx,c.season.id,invalid)).rejects.toMatchObject({status:422});
 expect(await database.client.merchandiseStyle.count()).toBe(count);
});
it("returns back-photo availability after creating a style with optional per-color photos",async()=>{
 const c=await seedCatalog(database.client),asset=await database.client.asset.create({data:{mime:"image/png",width:40,height:60,byteSize:1024,storageKey:randomUUID(),sha256:"a".repeat(64)}});
 const frontOnly=await service.createStyle(ctx,c.season.id,{...input,blankPhotos:[{colorPosition:0,side:"front",assetId:asset.id}]});
 expect(frontOnly.backPhotoColorIds).toEqual([]);
 const both=await service.createStyle(ctx,c.season.id,{...input,blankPhotos:[{colorPosition:0,side:"back",assetId:asset.id}]});
 expect(both.backPhotoColorIds).toEqual([both.colors[0].id]);
 expect((await service.getCatalog(ctx,c.season.id)).styles.find(s=>s.id===both.id)?.backPhotoColorIds).toEqual([both.colors[0].id]);
});
it("lists product photos per color and removes them, keeping a published season's front photos", async () => {
  const c = await seedCatalog(database.client), asset = await database.client.asset.create({ data: { mime: "image/jpeg", width: 30, height: 40, byteSize: 100, storageKey: `${randomUUID()}.jpg`, sha256: "e".repeat(64) } });
  for (const side of ["front", "back"] as const) await database.client.blankPhoto.create({ data: { styleId: c.style.id, colorId: c.color.id, scopeKey: c.color.id, side, assetId: asset.id } });
  const listed = (await service.getCatalog(ctx, c.season.id)).styles[0];
  expect(listed.photos).toEqual(expect.arrayContaining([{ colorId: c.color.id, side: "front", assetId: asset.id }, { colorId: c.color.id, side: "back", assetId: asset.id }]));
  const style = await service.removeBlankPhoto(ctx, c.style.id, 1, c.color.id, "back");
  expect(style).toMatchObject({ version: 2, photos: [{ side: "front" }], backPhotoColorIds: [] });
  await expect(service.removeBlankPhoto(ctx, c.style.id, 1, c.color.id, "front")).rejects.toMatchObject({ code: "STALE_VERSION" });
  await expect(service.removeBlankPhoto(ctx, c.style.id, 2, randomUUID(), "front")).rejects.toMatchObject({ code: "INVALID_COLOR" });
  await database.client.season.update({ where: { id: c.season.id }, data: { lifecycle: "PUBLISHED" } });
  await expect(service.removeBlankPhoto(ctx, c.style.id, 2, c.color.id, "front")).rejects.toMatchObject({ code: "PHOTO_REQUIRED", status: 409 });
});
it("adds merchandise without a placeholder shape", async () => {
  const c = await seedCatalog(database.client), { cut: _cut, ...rest } = input; void _cut;
  expect(await service.createStyle(ctx, c.season.id, rest)).toMatchObject({ cut: "classic" });
});
it("adds, renames, reprices and removes sizes, keeping sizes used by orders", async () => {
  const c = await seedCatalog(database.client);
  const saved = await service.saveStyleSizes(ctx, c.style.id, 1, [{ id: c.size.id, label: " Large ", priceCents: null }, { label: "2XL", priceCents: 2800 }, { label: "One size", priceCents: null }]);
  expect(saved.sizes.map(s => [s.label, s.priceCents])).toEqual([["Large", null], ["2XL", 2800], ["One size", null]]);
  expect(saved.sizes[0].id).toBe(c.size.id);
  const trimmed = await service.saveStyleSizes(ctx, c.style.id, saved.version, [{ id: saved.sizes[1].id, label: "2XL", priceCents: 3000 }, { id: c.size.id, label: "L", priceCents: 2600 }]);
  expect(trimmed.sizes.map(s => [s.label, s.priceCents])).toEqual([["2XL", 3000], ["L", 2600]]);
  await expect(service.saveStyleSizes(ctx, c.style.id, trimmed.version, [{ label: "S", priceCents: null }, { label: " s ", priceCents: null }])).rejects.toMatchObject({ status: 422 });
  await expect(service.saveStyleSizes(ctx, c.style.id, trimmed.version, [])).rejects.toMatchObject({ status: 422 });
  await expect(service.saveStyleSizes({ ...ctx, actor: { ...ctx.actor, role: "member" } }, c.style.id, trimmed.version, [{ label: "S", priceCents: null }])).rejects.toMatchObject({ status: 403 });
  await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Cancelled", code: "ABC123", cancelled: true, lines: { create: lineData(c) } } });
  const latest = await database.client.merchandiseStyle.findUniqueOrThrow({ where: { id: c.style.id } });
  await expect(service.saveStyleSizes(ctx, c.style.id, latest.version, [{ id: saved.sizes[1].id, label: "2XL", priceCents: 3000 }])).rejects.toMatchObject({ code: "SIZE_IN_USE" });
});
it("copies a template's size prices to sizes with the same name", async () => {
  const c = await seedCatalog(database.client);
  await service.saveStyleSizes(ctx, c.style.id, 1, [{ id: c.size.id, label: "L", priceCents: 2700 }]);
  const copy = await service.createStyle(ctx, c.season.id, { ...input, sizes: ["M", "l"], templateStyleId: c.style.id });
  expect(copy.sizes.map(s => [s.label, s.priceCents])).toEqual([["M", null], ["l", 2700]]);
});
it("creates sizes with their own prices, falling back to a template's price for a label alone", async () => {
  const c = await seedCatalog(database.client);
  await service.saveStyleSizes(ctx, c.style.id, 1, [{ id: c.size.id, label: "L", priceCents: 2700 }]);
  const style = await service.createStyle(ctx, c.season.id, { ...input, sizes: [{ label: " S ", priceCents: null }, { label: "2XL", priceCents: 2900 }, "L", { label: "s", priceCents: 100 }], templateStyleId: c.style.id });
  expect(style.sizes.map(s => [s.label, s.priceCents])).toEqual([["S", null], ["2XL", 2900], ["L", 2700]]);
  await expect(service.createStyle(ctx, c.season.id, { ...input, sizes: [{ label: "S", priceCents: 1.5 }] })).rejects.toMatchObject({ status: 422 });
});
