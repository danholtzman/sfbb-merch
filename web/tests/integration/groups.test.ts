import { beforeEach, afterEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { testDatabase } from "../fixtures/database";
import { createCatalogService, type CatalogStyle } from "../../src/features/catalog/service";
import { createGroupService } from "../../src/features/catalog/group-service";
import { createSeasonService } from "../../src/features/seasons/service";
import { createMerchTypeService } from "../../src/features/merch-types/service";
import { createMemberData } from "../../src/features/orders/member-data";
import type { RequestContext } from "../../src/domain/types";
const ctx: RequestContext = { actor: { role: "admin", sessionId: randomUUID() }, now: new Date("2026-10-14T12:00:00Z") };
let database: Awaited<ReturnType<typeof testDatabase>>, catalog: ReturnType<typeof createCatalogService>, groups: ReturnType<typeof createGroupService>, seasons: ReturnType<typeof createSeasonService>;
let seasonId: string, a: CatalogStyle, b: CatalogStyle;
const item = (name: string, colors: string[], extra: object = {}) => ({ name, description: "Cotton", unitPriceCents: 2500, colors: colors.map(name => ({ name, hex: "#1349DF" })), sizes: ["S"], ...extra });
const color = (style: CatalogStyle, name: string) => style.colors.find(c => c.name === name)!.id;
const newSeason = (name: string, copyFromSeasonId: string | null = null) => seasons.createSeason(ctx, { name, opensOn: "2027-03-01", closesOn: "2027-03-31", announcement: "", copyFromSeasonId, reuseArtwork: false });
beforeEach(async () => {
 database = await testDatabase(); catalog = createCatalogService(database.client); groups = createGroupService(database.client); seasons = createSeasonService(database.client);
 seasonId = (await database.client.season.create({ data: { name: "Fall", opensOn: "2026-10-01", closesOn: "2026-10-31" } })).id;
 a = await catalog.createStyle(ctx, seasonId, item("Tee, Cut A", ["Blue", "Black"])); b = await catalog.createStyle(ctx, seasonId, item("Tee, Cut B", ["Red", "Black"]));
});
afterEach(async () => { await database.close(); });
const create = (colorIds = [color(b, "Red"), color(b, "Black"), color(a, "Blue")]) => groups.createGroup(ctx, seasonId, { name: "Tees", styleIds: [a.id, b.id], colorIds });
const listed = async (id = seasonId) => (await catalog.getCatalog(ctx, id)).groups;

it("groups items, tells members which share a card without the admin name, and bumps the season", async () => {
 const before = (await database.client.season.findUniqueOrThrow({ where: { id: seasonId } })).version;
 const group = await create();
 expect(group).toMatchObject({ name: "Tees", version: 1, styleIds: [a.id, b.id], colorIds: [color(b, "Red"), color(b, "Black"), color(a, "Blue")] });
 expect(await listed()).toEqual([group]);
 const shop = await createMemberData(database.client).shop(ctx, seasonId);
 expect(shop.groups).toEqual([{ id: group.id, styleIds: group.styleIds, colorIds: group.colorIds }]);
 expect(shop.styles.map(s => s.name)).toEqual(["Tee, Cut A", "Tee, Cut B"]);
 expect((await database.client.season.findUniqueOrThrow({ where: { id: seasonId } })).version).toBe(before + 1);
});
it("changes and ungroups by version, and leaves the items alone", async () => {
 const group = await create(), input = { name: "Band tees", styleIds: [b.id, a.id], colorIds: [color(a, "Black"), color(b, "Red")] };
 const saved = await groups.updateGroup(ctx, group.id, 1, input);
 expect(saved).toEqual({ id: group.id, version: 2, ...input });
 await expect(groups.updateGroup(ctx, group.id, 1, input)).rejects.toMatchObject({ status: 409 });
 await expect(groups.deleteGroup(ctx, group.id, 1)).rejects.toMatchObject({ status: 409 });
 expect(await listed()).toEqual([saved]);
 await groups.deleteGroup(ctx, group.id, 2);
 expect(await listed()).toEqual([]); expect((await catalog.getCatalog(ctx, seasonId)).styles).toHaveLength(2);
 expect(await database.client.merchGroupColor.count()).toBe(0);
});
it("refuses items that can't share a card", async () => {
 const types = createMerchTypeService(database.client);
 const plain = await types.createType(ctx, { name: "Sticker", hasColors: false }), hoodie = await types.createType(ctx, { name: "Hoodie" });
 const other = await catalog.createStyle(ctx, seasonId, item("Hoodie", ["Navy"], { typeId: hoodie.id }));
 const stickers = [await catalog.createStyle(ctx, seasonId, item("Sticker 1", ["Standard"], { typeId: plain.id })), await catalog.createStyle(ctx, seasonId, item("Sticker 2", ["Standard"], { typeId: plain.id }))];
 const make = (styleIds: string[], colorIds: string[] = []) => groups.createGroup(ctx, seasonId, { name: "X", styleIds, colorIds });
 await expect(make([a.id])).rejects.toMatchObject({ code: "INVALID_INPUT" });
 await expect(make([a.id, a.id])).rejects.toMatchObject({ code: "INVALID_INPUT" });
 await expect(make([a.id, other.id])).rejects.toMatchObject({ code: "INVALID_GROUP" });
 await expect(make(stickers.map(s => s.id))).rejects.toMatchObject({ code: "INVALID_GROUP" });
 await expect(make([a.id, b.id], [color(a, "Black"), color(b, "Black")])).rejects.toMatchObject({ code: "INVALID_COLOR" });
 await expect(make([a.id, b.id], [color(other, "Navy")])).rejects.toMatchObject({ code: "INVALID_COLOR" });
 const elsewhere = await newSeason("Spring");
 await expect(groups.createGroup(ctx, elsewhere.id, { name: "X", styleIds: [a.id, b.id], colorIds: [] })).rejects.toMatchObject({ code: "INVALID_GROUP" });
 await create(); await expect(make([a.id, b.id])).rejects.toMatchObject({ code: "ALREADY_GROUPED" });
 await expect(groups.createGroup({ ...ctx, actor: { ...ctx.actor, role: "member" } }, seasonId, {})).rejects.toMatchObject({ status: 403 });
 // A grouped item keeps its type, and the type keeps its colors.
 await expect(catalog.updateStyleDetails(ctx, a.id, a.version, { description: "", manufacturerUrl: "", typeId: hoodie.id })).rejects.toMatchObject({ code: "STYLE_GROUPED" });
});
it("keeps a type's colors on while one of its groups uses them", async () => {
 const types = createMerchTypeService(database.client), type = await types.createType(ctx, { name: "Hat" });
 const hats = [await catalog.createStyle(ctx, seasonId, item("Hat 1", ["Navy"], { typeId: type.id })), await catalog.createStyle(ctx, seasonId, item("Hat 2", ["Red"], { typeId: type.id }))];
 const group = await groups.createGroup(ctx, seasonId, { name: "Hats", styleIds: hats.map(h => h.id), colorIds: [] });
 const off = () => types.updateType(ctx, type.id, type.version, { name: "Hat", hasColors: false });
 await expect(off()).rejects.toMatchObject({ code: "TYPE_IN_USE" });
 await groups.deleteGroup(ctx, group.id, group.version); expect((await off()).hasColors).toBe(false);
});
it("drops a removed color, and removes the group when an item's deletion leaves one", async () => {
 await create();
 b = await catalog.saveStyleColors(ctx, b.id, b.version, [{ id: color(b, "Red"), name: "Red", hex: "#FF0000" }]);
 expect((await listed())[0].colorIds).toEqual([color(b, "Red"), color(a, "Blue")]);
 await catalog.deleteStyle(ctx, b.id, b.version); expect(await listed()).toEqual([]);
});
it("copies groups with a season, pointing at the copied items and colors", async () => {
 const bottle = await catalog.createStyle(ctx, seasonId, item("Every tee", ["Gold"], { everySeason: true }));
 await groups.createGroup(ctx, seasonId, { name: "Tees", styleIds: [a.id, b.id, bottle.id], colorIds: [color(bottle, "Gold"), color(b, "Black")] });
 const copy = await newSeason("Spring", seasonId), next = await catalog.getCatalog(ctx, copy.id), named = (name: string) => next.styles.find(s => s.name === name)!;
 expect(next.groups).toHaveLength(1);
 expect(next.groups[0]).toMatchObject({ name: "Tees", styleIds: [named("Tee, Cut A").id, named("Tee, Cut B").id, bottle.id], colorIds: [color(bottle, "Gold"), color(named("Tee, Cut B"), "Black")] });
 expect(named("Tee, Cut A").id).not.toBe(a.id);
 // Keeping the every-season item in the new season only takes it out of the old season's group.
 const now = await catalog.getStyle(ctx, bottle.id); await catalog.setEverySeason(ctx, bottle.id, now.version, false, copy.id);
 expect((await listed())[0]).toMatchObject({ styleIds: [a.id, b.id], colorIds: [color(b, "Black")] });
 expect((await listed(copy.id))[0].styleIds).toContain(bottle.id);
 await seasons.deleteSeason(ctx, copy.id, (await database.client.season.findUniqueOrThrow({ where: { id: copy.id } })).version);
 expect(await database.client.merchGroup.count()).toBe(1);
});
