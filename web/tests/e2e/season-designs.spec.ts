import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { uploadArtwork } from "./member-setup";
import credentials from "../fixtures/credentials.json" with { type: "json" };

const art = (label: string, color: string) => sharp(Buffer.from(`<svg width="200" height="200" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="92" r="62" fill="${color}"/><text x="100" y="185" font-size="26" font-family="Arial" font-weight="700" fill="white" text-anchor="middle">${label}</text></svg>`)).png().toBuffer();
/** Screenshots wait for every thumbnail to finish loading. */
async function shot(page: Page, path: string) { await page.waitForFunction(() => [...document.images].every(i => i.complete)); await page.screenshot({ path }); }
async function openMerch(page: Page, seasonId: string) {
 await page.goto("/login"); await page.getByLabel("Username", { exact: true }).fill("admin"); await page.getByLabel("Password", { exact: true }).fill(credentials.adminPassword); await page.getByRole("button", { name: /Sign in/ }).click();
 await page.getByRole("tab", { name: "Merchandise", exact: true }).click();
 await page.getByRole("combobox", { name: "Switch season" }).selectOption(seasonId);
}

// Its own pass: the season it adds would change which season other admin tests select.
test.describe("season designs", { tag: "@season-designs" }, () => {
 test.beforeEach(({ isMobile }) => { test.skip(isMobile, "Merchandise administration is desktop only"); });
 test("adds designs with an explicit front and back, then starts new merchandise with the ones it checks", async ({ page, request }, info) => {
  const origin = "http://127.0.0.1:3100";
  const auth = await request.post("/api/auth/login", { headers: { Origin: origin }, data: { username: "admin", password: credentials.adminPassword } });
  const headers = { Origin: origin, "X-CSRF-Token": (await auth.json()).data.csrfToken };
  const created = await request.post("/api/admin/seasons", { headers, data: { name: `Designs ${randomUUID().slice(0, 6)}`, opensOn: "2031-04-01", closesOn: "2031-04-30", announcement: "", copyFromSeasonId: null, reuseArtwork: false } });
  expect(created.status()).toBe(200); const season = (await created.json()).data;
  for (const [name, hex] of [["Classic tee", "#1349DF"], ["Long sleeve tee", "#1B2A4A"]]) expect((await request.post(`/api/admin/seasons/${season.id}/catalog`, { headers, data: { name, description: "", unitPriceCents: 2500, colors: [{ name: "Navy", hex }], sizes: ["S", "M", "L"] } })).status()).toBe(200);
  const suffix = randomUUID().slice(0, 4);
  await uploadArtwork(request, headers, await art("SFBB", "#123b8f"), `Logo ${suffix}.png`);
  for (const [label, color] of [["Fog", "#8aa0b8"], ["Bridge", "#e5532d"], ["Cable car", "#c0392b"], ["Parade", "#2fa36b"]]) await uploadArtwork(request, headers, await art(label, color), `${label} ${suffix}.png`);

  await openMerch(page, season.id);
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Designs" }).click();
  await expect(page.getByText("No season designs yet.")).toBeVisible();
  await page.getByRole("button", { name: "Add several from gallery…" }).click();
  const chooser = page.getByRole("dialog", { name: "Add season designs" });
  // Nothing is assumed: the checked artwork starts as each design's front, with nothing on the back.
  await expect(chooser.getByRole("group", { name: "Side of the checked artwork" }).getByRole("button", { name: "Front" })).toHaveAttribute("aria-pressed", "true");
  await expect(chooser.getByRole("button", { name: "Choose back for these designs" })).toBeVisible();
  await chooser.getByRole("group", { name: "Side of the checked artwork" }).getByRole("button", { name: "Back" }).click();
  await chooser.getByRole("button", { name: "Choose front for these designs" }).click();
  const front = page.getByRole("dialog", { name: "Choose front for these designs" });
  await front.getByPlaceholder("Search artwork by name").fill(`Logo ${suffix}`); await front.getByRole("button", { name: `Logo ${suffix}` }).click(); await front.getByRole("button", { name: "Use artwork" }).click();
  await chooser.getByPlaceholder("Search artwork by name").fill(suffix);
  for (const label of ["Fog", "Bridge", "Cable car", "Parade"]) await chooser.getByRole("button", { name: `${label} ${suffix}` }).click();
  await expect(chooser.getByText("4 selected")).toBeVisible();
  await shot(page, info.outputPath("1-add-designs.png"));
  await chooser.getByRole("button", { name: "Add 4 designs" }).click();
  await expect(chooser).toHaveCount(0);
  const grid = page.getByRole("table");
  await expect(grid.getByRole("checkbox", { checked: true })).toHaveCount(8);
  // Every column shows its own front and back.
  await expect(grid.locator("thead img[alt=Front]")).toHaveCount(4);
  await expect(grid.locator("thead img[alt=Back]")).toHaveCount(4);

  // One more design, front only, that no item offers yet.
  await page.getByRole("button", { name: "+ New design…" }).click();
  const create = page.getByRole("dialog", { name: "New design" });
  await create.getByRole("button", { name: "Choose front artwork" }).click();
  const logo = page.getByRole("dialog", { name: "Choose front artwork" });
  await logo.getByPlaceholder("Search artwork by name").fill(`Logo ${suffix}`); await logo.getByRole("button", { name: `Logo ${suffix}` }).click(); await logo.getByRole("button", { name: "Use artwork" }).click();
  await expect(create.getByLabel("Design name")).toHaveValue(`Logo ${suffix}`);
  await create.getByLabel("Design name").fill(`Logo only ${suffix}`);
  await expect(create.getByRole("checkbox", { name: /Offer on all 2 items/ })).not.toBeChecked();
  await shot(page, info.outputPath("2-new-design.png"));
  await create.getByRole("button", { name: "Add design" }).click();
  await expect(create).toHaveCount(0);
  await expect(grid.getByRole("checkbox", { name: `Classic tee offers Logo only ${suffix}` })).not.toBeChecked();
  await expect(grid.locator("thead").getByText("No back")).toHaveCount(1);
  await grid.getByRole("checkbox", { name: `Long sleeve tee offers Parade ${suffix}` }).click();
  await expect(grid.getByRole("checkbox", { name: `Long sleeve tee offers Parade ${suffix}` })).not.toBeChecked();
  await expect(grid).toHaveAttribute("aria-busy", "false");
  await page.getByRole("heading", { name: "Season designs" }).scrollIntoViewIfNeeded(); await page.mouse.wheel(0, 200);
  await shot(page, info.outputPath("3-season-designs-grid.png"));

  // New merchandise starts with every season design and goes straight to placement.
  await page.getByRole("button", { name: "+ Add merchandise" }).click();
  await page.getByRole("dialog", { name: "Add merchandise" }).getByRole("button", { name: "Continue" }).click();
  const add = page.getByRole("dialog");
  await add.getByLabel("Merchandise name").fill("Raglan tee");
  await expect(add.getByText("All 5 season designs")).toBeVisible();
  await expect(add.getByRole("button", { name: /New design|just for this item/ })).toHaveCount(0);
  await add.getByRole("button", { name: "Choose which…" }).click();
  await add.getByRole("button", { name: "Uncheck all", exact: true }).click();
  await expect(add.getByText("0 of 5 season designs")).toBeVisible();
  await add.getByRole("button", { name: "Check all", exact: true }).click();
  for (const label of ["Cable car", "Logo only"]) await add.getByRole("checkbox", { name: new RegExp(`${label} ${suffix}`) }).uncheck();
  await expect(add.getByText("3 of 5 season designs")).toBeVisible();
  await add.getByText("3 of 5 season designs").scrollIntoViewIfNeeded();
  await shot(page, info.outputPath("4-new-merchandise-designs.png"));
  await add.getByRole("button", { name: "Done choosing" }).click();
  await add.getByRole("button", { name: "Add merchandise" }).click();
  const placement = page.getByRole("dialog", { name: "Artwork preview · Raglan tee" });
  await expect(placement.getByText(/Raglan tee added with 1 color and 3 designs\./)).toBeVisible();
  await expect(placement.getByRole("checkbox", { name: "Use this placement for all 3 designs" })).toBeChecked();
  await shot(page, info.outputPath("5-placement-after-add.png"));
  await placement.getByRole("button", { name: "Save placement" }).click();
  await expect(placement).toHaveCount(0);
  await expect(grid.getByRole("checkbox", { name: `Raglan tee offers Cable car ${suffix}` })).not.toBeChecked();
  await expect(grid.getByRole("checkbox", { name: `Raglan tee offers Fog ${suffix}` })).toBeChecked();

  // Each item's editor lists the season designs as a checklist.
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Items" }).click();
  await page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Raglan tee" }) }).getByRole("button", { name: "Manage merchandise" }).click();
  const manage = page.getByRole("dialog", { name: "Manage Raglan tee" });
  await manage.getByRole("checkbox", { name: new RegExp(`Cable car ${suffix}`) }).click();
  await expect(manage.getByText("All changes saved")).toBeVisible();
  await manage.getByRole("heading", { name: "Designs", exact: true }).scrollIntoViewIfNeeded();
  await shot(page, info.outputPath("6-manage-checklist.png"));
  const catalog = (await (await request.get(`/api/admin/seasons/${season.id}/catalog`)).json()).data;
  const raglan = catalog.styles.find((s: { name: string }) => s.name === "Raglan tee");
  expect(raglan.designs.map((d: { name: string }) => d.name).sort()).toEqual([`Bridge ${suffix}`, `Cable car ${suffix}`, `Fog ${suffix}`, `Parade ${suffix}`]);
 });

 test("marks a design for all seasons, shows it in another season, then turns it off", async ({ page, request }, info) => {
  const origin = "http://127.0.0.1:3100";
  const auth = await request.post("/api/auth/login", { headers: { Origin: origin }, data: { username: "admin", password: credentials.adminPassword } });
  const headers = { Origin: origin, "X-CSRF-Token": (await auth.json()).data.csrfToken };
  const tag = randomUUID().slice(0, 4), newSeason = async (name: string, month: string) => { const r = await request.post("/api/admin/seasons", { headers, data: { name, opensOn: `2032-${month}-01`, closesOn: `2032-${month}-28`, announcement: "", copyFromSeasonId: null, reuseArtwork: false } }); expect(r.status()).toBe(200); return (await r.json()).data; };
  const first = await newSeason(`Spring ${tag}`, "03"), second = await newSeason(`Fall ${tag}`, "09");
  for (const [season, name] of [[first, "Classic tee"], [second, "Zip hoodie"]]) expect((await request.post(`/api/admin/seasons/${season.id}/catalog`, { headers, data: { name, description: "", unitPriceCents: 2500, colors: [{ name: "Navy", hex: "#1B2A4A" }], sizes: ["M"] } })).status()).toBe(200);
  await uploadArtwork(request, headers, await art("SFBB", "#123b8f"), `Band logo ${tag}.png`);
  await uploadArtwork(request, headers, await art("Bridge", "#e5532d"), `Bridge ${tag}.png`);

  await openMerch(page, first.id);
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Designs" }).click();
  const grid = page.getByRole("table");
  // A season-only design, then an all-seasons design offered on this season's item.
  for (const [label, all] of [[`Bridge ${tag}`, false], [`Band logo ${tag}`, true]] as const) {
   await page.getByRole("button", { name: "+ New design…" }).click();
   const create = page.getByRole("dialog", { name: "New design" });
   await create.getByRole("button", { name: "Choose front artwork" }).click();
   const pick = page.getByRole("dialog", { name: "Choose front artwork" });
   await pick.getByPlaceholder("Search artwork by name").fill(label); await pick.getByRole("button", { name: label }).click(); await pick.getByRole("button", { name: "Use artwork" }).click();
   await create.getByRole("checkbox", { name: /Offer on all 1 item/ }).check();
   if (all) { await create.getByRole("checkbox", { name: /Use in all seasons/ }).check(); await shot(page, info.outputPath("1-new-design-all-seasons.png")); }
   await create.getByRole("button", { name: "Add design" }).click();
   await expect(create).toHaveCount(0);
  }
  // All-seasons designs come first, tagged.
  await expect(grid.locator("thead .design-col-name").first()).toHaveText(`Band logo ${tag}`);
  await expect(grid.locator("thead .all-seasons-tag")).toHaveCount(1);
  await shot(page, info.outputPath("2-grid-first-season.png"));

  // The other season lists it too, unchecked for its own item.
  await page.getByRole("combobox", { name: "Switch season" }).selectOption(second.id);
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Designs" }).click();
  await expect(grid.getByRole("checkbox", { name: `Zip hoodie offers Band logo ${tag}` })).not.toBeChecked();
  await expect(grid.locator("thead").getByText(`Bridge ${tag}`)).toHaveCount(0);
  await grid.getByRole("checkbox", { name: `Zip hoodie offers Band logo ${tag}` }).click();
  await expect(grid.getByRole("checkbox", { name: `Zip hoodie offers Band logo ${tag}` })).toBeChecked();
  await expect(grid).toHaveAttribute("aria-busy", "false");
  await shot(page, info.outputPath("3-grid-other-season.png"));

  // Editing it says the change reaches both seasons; turning it off warns which seasons keep a copy.
  await grid.getByRole("button", { name: `Edit Band logo ${tag}` }).click();
  const edit = page.getByRole("dialog", { name: `Edit Band logo ${tag}` });
  await expect(edit.getByText("Changes apply in every season, to the 2 items that offer this design.", { exact: false })).toBeVisible();
  await shot(page, info.outputPath("4-edit-all-seasons.png"));
  await edit.getByRole("checkbox", { name: /Use in all seasons/ }).uncheck();
  await expect(edit.getByText(`Spring ${tag}`)).toBeVisible();
  await shot(page, info.outputPath("5-turn-off-warning.png"));
  await edit.getByRole("button", { name: "Save design" }).click();
  await expect(edit).toHaveCount(0);
  await expect(grid.locator("thead .all-seasons-tag")).toHaveCount(0);
  await expect(grid.getByRole("checkbox", { name: `Zip hoodie offers Band logo ${tag}` })).toBeChecked();
  // The first season keeps its own copy, still offered on its item.
  await page.getByRole("combobox", { name: "Switch season" }).selectOption(first.id);
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Designs" }).click();
  await expect(grid.getByRole("checkbox", { name: `Classic tee offers Band logo ${tag}` })).toBeChecked();
 });
});
