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
 test("adds back designs with one shared front to every item, then starts new merchandise with them", async ({ page, request }, info) => {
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
  await page.getByRole("button", { name: "+ Add designs from gallery…" }).click();
  const chooser = page.getByRole("dialog", { name: "Add season designs" });
  await expect(chooser.getByRole("group", { name: "Side of the checked artwork" }).getByRole("button", { name: "Back" })).toHaveAttribute("aria-pressed", "true");
  await chooser.getByRole("button", { name: "Choose front on every new design" }).click();
  const front = page.getByRole("dialog", { name: "Choose front on every new design" });
  await front.getByPlaceholder("Search artwork by name").fill(`Logo ${suffix}`); await front.getByRole("button", { name: `Logo ${suffix}` }).click(); await front.getByRole("button", { name: "Use artwork" }).click();
  await chooser.getByPlaceholder("Search artwork by name").fill(suffix);
  for (const label of ["Fog", "Bridge", "Cable car", "Parade"]) await chooser.getByRole("button", { name: `${label} ${suffix}` }).click();
  await expect(chooser.getByText("4 selected")).toBeVisible();
  await shot(page, info.outputPath("1-add-designs.png"));
  await chooser.getByRole("button", { name: "Add 4 designs" }).click();
  await expect(chooser).toHaveCount(0);
  const grid = page.getByRole("table");
  await expect(grid.getByRole("checkbox", { checked: true })).toHaveCount(8);
  await expect(page.getByText("Same front on every design")).toBeVisible();
  await grid.getByRole("checkbox", { name: `Long sleeve tee offers Parade ${suffix}` }).click();
  await expect(grid.getByRole("checkbox", { name: `Long sleeve tee offers Parade ${suffix}` })).not.toBeChecked();
  await expect(grid).toHaveAttribute("aria-busy", "false");
  await page.getByRole("heading", { name: "Season designs" }).scrollIntoViewIfNeeded(); await page.mouse.wheel(0, 200);
  await shot(page, info.outputPath("2-season-designs-grid.png"));

  // New merchandise starts with every season design and goes straight to placement.
  await page.getByRole("button", { name: "+ Add merchandise" }).click();
  await page.getByRole("dialog", { name: "Add merchandise" }).getByRole("button", { name: "Continue" }).click();
  const add = page.getByRole("dialog");
  await add.getByLabel("Merchandise name").fill("Raglan tee");
  await expect(add.getByText("All 4 season designs")).toBeVisible();
  await add.getByRole("button", { name: "Choose which…" }).click();
  await add.getByRole("checkbox", { name: new RegExp(`Cable car ${suffix}`) }).uncheck();
  await expect(add.getByText("3 of 4 season designs")).toBeVisible();
  await add.getByRole("button", { name: "Done choosing" }).click();
  await add.getByText("3 of 4 season designs").scrollIntoViewIfNeeded();
  await shot(page, info.outputPath("3-new-merchandise-designs.png"));
  await add.getByRole("button", { name: "Add merchandise" }).click();
  const placement = page.getByRole("dialog", { name: "Artwork preview · Raglan tee" });
  await expect(placement.getByText(/Raglan tee added with 1 color and 3 designs\./)).toBeVisible();
  await expect(placement.getByRole("checkbox", { name: "Use this placement for all 3 designs" })).toBeChecked();
  await shot(page, info.outputPath("4-placement-after-add.png"));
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
  await manage.getByRole("heading", { name: "Season designs" }).scrollIntoViewIfNeeded();
  await shot(page, info.outputPath("5-manage-checklist.png"));
  const catalog = (await (await request.get(`/api/admin/seasons/${season.id}/catalog`)).json()).data;
  const raglan = catalog.styles.find((s: { name: string }) => s.name === "Raglan tee");
  expect(raglan.designs.map((d: { name: string }) => d.name).sort()).toEqual([`Bridge ${suffix}`, `Cable car ${suffix}`, `Fog ${suffix}`, `Parade ${suffix}`]);
 });
});
