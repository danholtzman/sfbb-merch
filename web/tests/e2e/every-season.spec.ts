import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import credentials from "../fixtures/credentials.json" with { type: "json" };

const shots = process.env.EVERY_SEASON_SHOTS;
async function shot(page: Page, name: string) { if (shots) { await page.waitForFunction(() => [...document.images].every(i => i.complete)); await page.screenshot({ path: `${shots}/${name}.png` }); } }
async function openMerch(page: Page, seasonId: string) {
 await page.goto("/login"); await page.getByLabel("Username", { exact: true }).fill("admin"); await page.getByLabel("Password", { exact: true }).fill(credentials.adminPassword); await page.getByRole("button", { name: /Sign in/ }).click();
 await page.getByRole("tab", { name: "Merchandise", exact: true }).click();
 await page.getByRole("combobox", { name: "Switch season" }).selectOption(seasonId);
}

// Its own pass: an every-season item shows in every season, which would change other admin tests.
test.describe("every-season merchandise", { tag: "@every-season" }, () => {
 test.beforeEach(({ isMobile }) => { test.skip(isMobile, "Merchandise administration is desktop only"); });
 test("adds a water bottle for every season, skips it in one season and offers it again", async ({ page, request }) => {
  const origin = "http://127.0.0.1:3100";
  const auth = await request.post("/api/auth/login", { headers: { Origin: origin }, data: { username: "admin", password: credentials.adminPassword } });
  const headers = { Origin: origin, "X-CSRF-Token": (await auth.json()).data.csrfToken };
  const make = async (name: string, opensOn: string, closesOn: string) => (await (await request.post("/api/admin/seasons", { headers, data: { name, opensOn, closesOn, announcement: "", copyFromSeasonId: null, reuseArtwork: false } })).json()).data;
  const suffix = randomUUID().slice(0, 4);
  const spring = await make(`Spring ${suffix}`, "2031-03-01", "2031-03-31");
  const type = (await (await request.post("/api/admin/merch-types", { headers, data: { name: `Water bottle ${suffix}`, supportsArtwork: false } })).json()).data;
  expect((await request.post(`/api/admin/seasons/${spring.id}/catalog`, { headers, data: { name: "Spring tee", description: "Cotton", unitPriceCents: 2500, colors: [{ name: "Navy", hex: "#1B2A4A" }], sizes: ["S", "M", "L"] } })).status()).toBe(200);

  await openMerch(page, spring.id);
  await page.getByRole("button", { name: "+ Add merchandise" }).click();
  await page.getByRole("radio", { name: new RegExp(`Water bottle ${suffix}`) }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Merchandise name").fill("SFBB water bottle");
  await page.getByLabel("Description").fill("Insulated steel");
  await page.getByRole("checkbox", { name: /Offer every season/ }).check();
  await expect(page.getByText(`It shows in Spring ${suffix}, in every draft season`)).toBeVisible();
  await page.getByText("Offer every season").scrollIntoViewIfNeeded();
  await shot(page, "1-add-every-season");
  await page.getByRole("button", { name: "Add merchandise", exact: true }).click();
  const bottle = page.locator(".style-section", { hasText: "SFBB water bottle" });
  await expect(bottle.locator(".every-season-tag")).toHaveText("Every season");

  // A season created afterwards offers it too.
  const fall = await make(`Fall ${suffix}`, "2031-09-01", "2031-09-30");
  await page.reload(); await page.getByRole("tab", { name: "Merchandise", exact: true }).click();
  await page.getByRole("combobox", { name: "Switch season" }).selectOption(fall.id);
  await expect(page.locator(".style-section", { hasText: "SFBB water bottle" })).toBeVisible();
  await expect(page.locator(".style-section", { hasText: "Spring tee" })).toHaveCount(0);

  // Skip it in Fall from Manage merchandise › Seasons.
  await page.locator(".style-section", { hasText: "SFBB water bottle" }).getByRole("button", { name: "Manage merchandise" }).click();
  const dialog = page.getByRole("dialog", { name: "Manage SFBB water bottle" });
  const list = dialog.getByRole("list", { name: "Seasons that offer SFBB water bottle" });
  await expect(list.getByRole("checkbox", { name: `Fall ${suffix}` })).toBeChecked();
  await list.getByRole("checkbox", { name: `Fall ${suffix}` }).click();
  await expect(dialog.getByText("All changes saved")).toBeVisible();
  await expect(list.getByRole("checkbox", { name: `Fall ${suffix}` })).not.toBeChecked();
  await list.scrollIntoViewIfNeeded();
  await shot(page, "3-manage-seasons");
  // Turning "every season" off asks first.
  await dialog.getByRole("checkbox", { name: /Offer every season/ }).click();
  await expect(dialog.getByRole("heading", { name: `Offer SFBB water bottle in Fall ${suffix} only?` })).toBeVisible();
  await shot(page, "4-turn-off");
  await dialog.getByRole("button", { name: "Keep every season" }).click();
  await dialog.getByRole("button", { name: "Done" }).click();

  const skipped = page.locator(".style-section", { hasText: "SFBB water bottle" });
  await expect(skipped).toHaveClass(/skipped/);
  await expect(skipped.getByText("Skipped this season")).toBeVisible();
  await page.locator(".style-section", { hasText: "SFBB water bottle" }).scrollIntoViewIfNeeded();
  await shot(page, "2-merchandise-list-skipped");
  await skipped.getByRole("button", { name: `Offer it in Fall ${suffix}` }).click();
  await expect(skipped.getByText("Skipped this season")).toHaveCount(0);
  await expect(skipped).not.toHaveClass(/skipped/);
 });
});
