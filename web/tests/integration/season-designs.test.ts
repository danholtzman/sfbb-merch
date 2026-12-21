import { beforeEach, afterEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { testDatabase, seedCatalog, lineData, galleryArtwork } from "../fixtures/database";
import { createSeasonDesignService } from "../../src/features/catalog/season-designs";
import { createCatalogService } from "../../src/features/catalog/service";
import { createSeasonService } from "../../src/features/seasons/service";
import type { RequestContext } from "../../src/domain/types";
const ctx: RequestContext = { actor: { role: "admin", sessionId: randomUUID() }, now: new Date("2026-10-14T12:00:00Z") };
let database: Awaited<ReturnType<typeof testDatabase>>;
let designs: ReturnType<typeof createSeasonDesignService>, catalog: ReturnType<typeof createCatalogService>;
beforeEach(async () => { database = await testDatabase(); designs = createSeasonDesignService(database.client); catalog = createCatalogService(database.client); });
afterEach(async () => { await database.close(); });
const newTee = (name: string) => ({ name, description: "", unitPriceCents: 2500, colors: [{ name: "Navy", hex: "#112244" }], sizes: ["M"] });

it("adds one design per back artwork with a shared front, on every item, replacing the placeholder", async () => {
  const c = await seedCatalog(database.client);
  const placeholder = await catalog.createStyle(ctx, c.season.id, newTee("Raglan tee"));
  expect(placeholder.designs.map(d => d.name)).toEqual(["Main design"]);
  const logo = await galleryArtwork(database.client, "Band logo"), backs = [await galleryArtwork(database.client, "Fog city"), await galleryArtwork(database.client, "Cable car")];
  const snapshot = await designs.addFromArtwork(ctx, c.season.id, { artworkIds: backs.map(b => b.id), side: "back", sharedArtworkId: logo.id });
  expect(snapshot.designs.map(d => [d.name, d.frontArtworkId, d.backArtworkId])).toEqual([["Fog city", logo.id, backs[0].id], ["Cable car", logo.id, backs[1].id]]);
  // Both items offer both; the seeded design stays, the placeholder goes.
  const tee = snapshot.items.find(i => i.id === c.style.id)!, raglan = snapshot.items.find(i => i.id === placeholder.id)!;
  expect(tee.offers).toHaveLength(2); expect(tee.designCount).toBe(3);
  expect(raglan.offers).toHaveLength(2); expect(raglan.designCount).toBe(2);
  const raglanDesigns = await database.client.design.findMany({ where: { styleId: placeholder.id }, orderBy: { position: "asc" } });
  expect(raglanDesigns.map(d => [d.name, d.frontArtworkId, d.backArtworkId])).toEqual([["Fog city", logo.id, backs[0].id], ["Cable car", logo.id, backs[1].id]]);
  // Adding the same pair again is skipped.
  expect((await designs.addFromArtwork(ctx, c.season.id, { artworkIds: [backs[0].id], side: "back", sharedArtworkId: logo.id })).designs).toHaveLength(2);
});

it("starts new items with the season designs they are given, and copies placements to designs added later", async () => {
  const c = await seedCatalog(database.client);
  const [a, b, d] = [await galleryArtwork(database.client, "Crest"), await galleryArtwork(database.client, "Sunrise"), await galleryArtwork(database.client, "Parade")];
  let snapshot = await designs.addFromArtwork(ctx, c.season.id, { artworkIds: [a.id, b.id], offerOnAll: false });
  const style = await catalog.createStyle(ctx, c.season.id, { ...newTee("Long sleeve"), seasonDesignIds: snapshot.designs.map(sd => sd.id) });
  expect(style.designs.map(x => [x.name, x.seasonDesignId])).toEqual(snapshot.designs.map(sd => [sd.name, sd.id]));
  await database.client.placement.create({ data: { styleId: style.id, designId: style.designs[0].id, side: "front", scopeKey: "all", x: 40, y: 30, width: 22, rotation: 0 } });
  snapshot = await designs.addFromArtwork(ctx, c.season.id, { artworkIds: [d.id] });
  const parade = await database.client.design.findFirstOrThrow({ where: { styleId: style.id, name: "Parade" } });
  expect(await database.client.placement.findFirst({ where: { designId: parade.id } })).toMatchObject({ x: 40, y: 30, width: 22 });
  expect(snapshot.items.find(i => i.id === style.id)!.offers).toHaveLength(3);
});

it("keeps every linked design in step when a season design is edited, and refuses item-level edits", async () => {
  const c = await seedCatalog(database.client);
  const front = await galleryArtwork(database.client, "Crest"), back = await galleryArtwork(database.client, "Back 76");
  let snapshot = await designs.addFromArtwork(ctx, c.season.id, { artworkIds: [front.id] });
  const sd = snapshot.designs[0];
  snapshot = await designs.update(ctx, sd.id, sd.version, { name: "Club crest", frontArtworkId: front.id, backArtworkId: back.id });
  const linked = await database.client.design.findFirstOrThrow({ where: { seasonDesignId: sd.id } });
  expect(linked).toMatchObject({ name: "Club crest", frontArtworkId: front.id, backArtworkId: back.id });
  await expect(catalog.updateDesign(ctx, linked.id, linked.version, { name: "Other", frontArtworkId: null, backArtworkId: null })).rejects.toMatchObject({ code: "SEASON_DESIGN" });
  // A season design can't take a name an item already uses for its own design.
  await expect(designs.update(ctx, sd.id, snapshot.designs[0].version, { name: "Season artwork", frontArtworkId: front.id, backArtworkId: null })).rejects.toMatchObject({ status: 422 });
});

it("turns designs on and off per item, keeping designs with orders and each item's last design", async () => {
  const c = await seedCatalog(database.client);
  const art = await galleryArtwork(database.client, "Crest");
  const sd = (await designs.addFromArtwork(ctx, c.season.id, { artworkIds: [art.id], offerOnAll: false })).designs[0];
  const only = await catalog.createStyle(ctx, c.season.id, { ...newTee("Tank"), seasonDesignIds: [sd.id] });
  await expect(designs.setOffers(ctx, c.season.id, [{ seasonDesignId: sd.id, styleId: only.id, offered: false }])).rejects.toMatchObject({ code: "LAST_DESIGN" });
  let snapshot = await designs.setOffers(ctx, c.season.id, [{ seasonDesignId: sd.id, styleId: c.style.id, offered: true }]);
  expect(snapshot.items.find(i => i.id === c.style.id)!.offers).toHaveLength(1);
  const linked = snapshot.items.find(i => i.id === c.style.id)!.offers[0].designId;
  await database.client.order.create({ data: { seasonId: c.season.id, fullName: "Alex", code: "BR4SS2", lines: { create: { ...lineData(c), designId: linked, designName: "Crest" } } } });
  await expect(designs.setOffers(ctx, c.season.id, [{ seasonDesignId: sd.id, styleId: c.style.id, offered: false }])).rejects.toMatchObject({ code: "DESIGN_IN_USE" });
  await expect(designs.remove(ctx, sd.id, sd.version)).rejects.toMatchObject({ status: 409 });
  snapshot = await designs.list(ctx, c.season.id);
  expect(snapshot.items.find(i => i.id === c.style.id)!.offers[0]).toMatchObject({ locked: true });
  // Per item, from Manage merchandise.
  const extra = (await designs.addFromArtwork(ctx, c.season.id, { artworkIds: [(await galleryArtwork(database.client, "Fog")).id], offerOnAll: false })).designs[1];
  const on = await catalog.setSeasonDesignOffered(ctx, only.id, extra.id, true);
  expect(on.designs.map(d => d.name)).toEqual(["Crest", "Fog"]);
  const off = await catalog.setSeasonDesignOffered(ctx, only.id, sd.id, false);
  expect(off.designs.map(d => d.name)).toEqual(["Fog"]); expect(off.removedDesignIds).toHaveLength(1);
});

it("copies season designs and their links into a new season", async () => {
  const c = await seedCatalog(database.client);
  const art = await galleryArtwork(database.client, "Crest");
  await designs.addFromArtwork(ctx, c.season.id, { artworkIds: [art.id] });
  const next = await createSeasonService(database.client).createSeason(ctx, { name: "Next", opensOn: "2027-01-01", closesOn: "2027-01-31", announcement: "", copyFromSeasonId: c.season.id, reuseArtwork: true });
  const snapshot = await designs.list(ctx, next.id);
  expect(snapshot.designs).toMatchObject([{ name: "Crest", frontArtworkId: art.id }]);
  expect(snapshot.items[0].offers).toHaveLength(1);
});

it("swaps the shared front on every season design that uses it", async () => {
  const c = await seedCatalog(database.client);
  const logo = await galleryArtwork(database.client, "Logo"), next = await galleryArtwork(database.client, "New logo"), backs = [await galleryArtwork(database.client, "A"), await galleryArtwork(database.client, "B")];
  await designs.addFromArtwork(ctx, c.season.id, { artworkIds: backs.map(b => b.id), side: "back", sharedArtworkId: logo.id });
  const snapshot = await designs.replaceArtwork(ctx, c.season.id, { side: "front", fromArtworkId: logo.id, toArtworkId: next.id });
  expect(snapshot.designs.map(d => d.frontArtworkId)).toEqual([next.id, next.id]);
  expect(await database.client.design.count({ where: { styleId: c.style.id, frontArtworkId: next.id } })).toBe(2);
});

it("adds one design with the front and back chosen for it, offered on no item unless asked", async () => {
  const c = await seedCatalog(database.client);
  const logo = await galleryArtwork(database.client, "Band logo"), fog = await galleryArtwork(database.client, "Fog city");
  let snapshot = await designs.create(ctx, c.season.id, { name: "Logo only", frontArtworkId: logo.id, backArtworkId: null });
  expect(snapshot.designs.map(d => [d.name, d.frontArtworkId, d.backArtworkId])).toEqual([["Logo only", logo.id, null]]);
  expect(snapshot.items.find(i => i.id === c.style.id)!.offers).toEqual([]);
  snapshot = await designs.create(ctx, c.season.id, { name: "Fog city", frontArtworkId: logo.id, backArtworkId: fog.id, offerOnAll: true });
  const fogCity = snapshot.designs.find(d => d.name === "Fog city")!;
  expect(snapshot.items.find(i => i.id === c.style.id)!.offers.map(o => o.seasonDesignId)).toEqual([fogCity.id]);
  // A name already used by a design with other artwork is refused; other artwork must exist.
  await expect(designs.create(ctx, c.season.id, { name: " logo ONLY ", frontArtworkId: fog.id, backArtworkId: null })).rejects.toMatchObject({ status: 422 });
  await expect(designs.create(ctx, c.season.id, { name: "Missing", frontArtworkId: randomUUID(), backArtworkId: null })).rejects.toMatchObject({ code: "INVALID_ARTWORK" });
});

it("shows an all-seasons design in every season, and edits it everywhere", async () => {
  const c = await seedCatalog(database.client), seasons = createSeasonService(database.client);
  const logo = await galleryArtwork(database.client, "Band logo"), crest = await galleryArtwork(database.client, "Crest");
  let snapshot = await designs.create(ctx, c.season.id, { name: "Band logo", frontArtworkId: logo.id, backArtworkId: null, offerOnAll: true, allSeasons: true });
  const all = snapshot.designs.find(d => d.name === "Band logo")!;
  expect(all).toMatchObject({ allSeasons: true, seasonId: null });
  expect(all.offeredIn).toEqual([{ seasonId: c.season.id, name: "Test season", items: 1 }]);
  // A new season, even an empty one, lists it first, and its new items can offer it.
  const next = await seasons.createSeason(ctx, { name: "Next", opensOn: "2027-01-01", closesOn: "2027-01-31", announcement: "", copyFromSeasonId: null, reuseArtwork: false });
  await designs.create(ctx, next.id, { name: "Parade", frontArtworkId: crest.id, backArtworkId: null });
  const style = await catalog.createStyle(ctx, next.id, { ...newTee("Hoodie"), seasonDesignIds: [all.id] });
  expect(style.designs.map(d => [d.name, d.seasonDesignId])).toEqual([["Band logo", all.id]]);
  snapshot = await designs.list(ctx, next.id);
  expect(snapshot.designs.map(d => [d.name, d.allSeasons])).toEqual([["Band logo", true], ["Parade", false]]);
  // Its name is taken in every season.
  await expect(designs.create(ctx, next.id, { name: "band logo", frontArtworkId: crest.id, backArtworkId: null })).rejects.toMatchObject({ status: 422 });
  // An edit from either season reaches items in both.
  snapshot = await designs.update(ctx, all.id, all.version, { name: "Logo", frontArtworkId: crest.id, backArtworkId: logo.id, seasonId: next.id });
  expect(snapshot.designs[0]).toMatchObject({ name: "Logo", allSeasons: true });
  const linked = await database.client.design.findMany({ where: { seasonDesignId: all.id } });
  expect(linked).toHaveLength(2);
  for (const d of linked) expect([d.name, d.frontArtworkId, d.backArtworkId]).toEqual(["Logo", crest.id, logo.id]);
  // Copying a season keeps offering it rather than copying it.
  const copy = await seasons.createSeason(ctx, { name: "Copy", opensOn: "2027-03-01", closesOn: "2027-03-31", announcement: "", copyFromSeasonId: next.id, reuseArtwork: false });
  const copied = await database.client.design.findFirstOrThrow({ where: { style: { seasonId: copy.id } } });
  expect([copied.seasonDesignId, copied.frontArtworkId]).toEqual([all.id, crest.id]);
  expect((await designs.list(ctx, copy.id)).designs.filter(d => d.allSeasons)).toHaveLength(1);
});

it("turns all seasons on by merging same-named copies, and off by giving each season its own copy", async () => {
  const c = await seedCatalog(database.client), seasons = createSeasonService(database.client);
  const logo = await galleryArtwork(database.client, "Band logo");
  let snapshot = await designs.create(ctx, c.season.id, { name: "Band logo", frontArtworkId: logo.id, backArtworkId: null, offerOnAll: true });
  const own = snapshot.designs.find(d => d.name === "Band logo")!;
  const next = await seasons.createSeason(ctx, { name: "Next", opensOn: "2027-01-01", closesOn: "2027-01-31", announcement: "", copyFromSeasonId: c.season.id, reuseArtwork: true });
  const nextCopy = (await designs.list(ctx, next.id)).designs.find(d => d.name === "Band logo")!;
  expect(nextCopy.id).not.toBe(own.id);
  // Turning it on in the first season merges the next season's copy, which has the same artwork.
  snapshot = await designs.update(ctx, own.id, own.version, { name: "Band logo", frontArtworkId: logo.id, backArtworkId: null, allSeasons: true, seasonId: c.season.id });
  const all = snapshot.designs.find(d => d.name === "Band logo")!;
  expect(all.allSeasons).toBe(true);
  expect(all.offeredIn.map(s => [s.name, s.items])).toEqual([["Test season", 1], ["Next", 1]]);
  expect(await database.client.seasonDesign.count({ where: { id: nextCopy.id } })).toBe(0);
  // A third season with a different "Band logo" blocks turning another one on.
  const third = await seasons.createSeason(ctx, { name: "Third", opensOn: "2027-05-01", closesOn: "2027-05-31", announcement: "", copyFromSeasonId: null, reuseArtwork: false });
  const other = await galleryArtwork(database.client, "Other logo");
  // Not visible in Third while all-seasons, so first turn it off from Next.
  snapshot = await designs.update(ctx, all.id, all.version, { name: "Band logo", frontArtworkId: logo.id, backArtworkId: null, allSeasons: false, seasonId: next.id });
  const kept = snapshot.designs.find(d => d.name === "Band logo")!;
  expect(kept).toMatchObject({ id: all.id, allSeasons: false, seasonId: next.id });
  // The first season got its own copy, linked to its item; the third season has none.
  const firstCopy = (await designs.list(ctx, c.season.id)).designs.find(d => d.name === "Band logo")!;
  expect(firstCopy.id).not.toBe(all.id);
  expect((await designs.list(ctx, c.season.id)).items[0].offers.some(o => o.seasonDesignId === firstCopy.id)).toBe(true);
  expect((await designs.list(ctx, third.id)).designs).toEqual([]);
  await designs.create(ctx, third.id, { name: "Band logo", frontArtworkId: other.id, backArtworkId: null });
  await expect(designs.update(ctx, kept.id, kept.version, { name: "Band logo", frontArtworkId: logo.id, backArtworkId: null, allSeasons: true, seasonId: next.id })).rejects.toMatchObject({ status: 422 });
});

it("removes an all-seasons design from every season", async () => {
  const c = await seedCatalog(database.client), seasons = createSeasonService(database.client);
  const logo = await galleryArtwork(database.client, "Band logo");
  const all = (await designs.create(ctx, c.season.id, { name: "Band logo", frontArtworkId: logo.id, backArtworkId: null, offerOnAll: true, allSeasons: true })).designs[0];
  const next = await seasons.createSeason(ctx, { name: "Next", opensOn: "2027-01-01", closesOn: "2027-01-31", announcement: "", copyFromSeasonId: null, reuseArtwork: false });
  await catalog.createStyle(ctx, next.id, { ...newTee("Hoodie"), seasonDesignIds: [all.id] });
  const parade = await galleryArtwork(database.client, "Parade");
  await designs.create(ctx, next.id, { name: "Parade", frontArtworkId: parade.id, backArtworkId: null, offerOnAll: true });
  const snapshot = await designs.remove(ctx, all.id, (await designs.list(ctx, next.id)).designs[0].version, next.id);
  expect(snapshot.designs.map(d => d.name)).toEqual(["Parade"]);
  expect(await database.client.design.count({ where: { name: "Band logo" } })).toBe(0);
});
