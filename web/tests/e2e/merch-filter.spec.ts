import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import credentials from "../fixtures/credentials.json" with { type: "json" };

const shots = process.env.MERCH_FILTER_SHOTS;
async function shot(page: Page, name: string) { if (shots) { await expect(page.getByText("Loading preview…")).toHaveCount(0, { timeout: 20000 }); await page.waitForFunction(() => [...document.images].every(i => i.complete)); await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); } }

test("admins search merchandise and filter it by type", async ({ page, request }) => {
 const origin = "http://127.0.0.1:3100";
 const auth = await request.post("/api/auth/login", { headers: { Origin: origin }, data: { username: "admin", password: credentials.adminPassword } });
 const headers = { Origin: origin, "X-CSRF-Token": (await auth.json()).data.csrfToken };
 const suffix = randomUUID().slice(0, 4);
 const season = (await (await request.post("/api/admin/seasons", { headers, data: { name: `Filter ${suffix}`, opensOn: "2032-03-01", closesOn: "2032-03-31", announcement: "", copyFromSeasonId: null, reuseArtwork: false } })).json()).data;
 const pin = (await (await request.post("/api/admin/merch-types", { headers, data: { name: `Pin ${suffix}`, supportsArtwork: false } })).json()).data;
 const add = async (data: Record<string, unknown>) => expect((await request.post(`/api/admin/seasons/${season.id}/catalog`, { headers, data: { description: "", unitPriceCents: 2500, colors: [{ name: "Navy", hex: "#1B2A4A" }], sizes: ["S", "M"], ...data } })).status()).toBe(200);
 await add({ name: "Classic tee", description: "Soft cotton" });
 await add({ name: "Youth tee", colors: [{ name: "Band blue", hex: "#234FA0" }] });
 await add({ name: "Enamel pin", typeId: pin.id, unitPriceCents: 800 });
 await add({ name: "Lapel pin", typeId: pin.id, unitPriceCents: 600 });

 await page.goto("/login"); await page.getByLabel("Username", { exact: true }).fill("admin"); await page.getByLabel("Password", { exact: true }).fill(credentials.adminPassword); await page.getByRole("button", { name: /Sign in/ }).click();
 await page.getByRole("tab", { name: "Merchandise", exact: true }).click();
 await page.getByRole("combobox", { name: "Switch season" }).selectOption(season.id);
 const names = page.locator(".style-section h3");
 await expect(names).toHaveText(["Classic tee", "Youth tee", "Enamel pin", "Lapel pin"]);
 const types = page.getByRole("group", { name: "Show merchandise type" });
 await expect(types.getByRole("button", { name: "All types 4" })).toHaveAttribute("aria-pressed", "true");
 await shot(page, "1-search-and-type-filter");

 // Filtering by type.
 await types.getByRole("button", { name: `Pin ${suffix} 2` }).click();
 await expect(names).toHaveText(["Enamel pin", "Lapel pin"]);
 await expect(page.getByText("Showing 2 of 4 items")).toBeVisible();
 await shot(page, "2-filtered-by-type");

 // Search works with the type filter, and on its own matches descriptions and colors.
 await page.getByRole("searchbox", { name: "Search merchandise" }).fill("lapel");
 await expect(names).toHaveText(["Lapel pin"]);
 await types.getByRole("button", { name: "All types 4" }).click();
 await page.getByRole("searchbox", { name: "Search merchandise" }).fill("cotton");
 await expect(names).toHaveText(["Classic tee"]);
 await page.getByRole("searchbox", { name: "Search merchandise" }).fill("band blue");
 await expect(names).toHaveText(["Youth tee"]);
 await shot(page, "3-search");

 // No match offers a way back to everything.
 await page.getByRole("searchbox", { name: "Search merchandise" }).fill("hoodie");
 await expect(names).toHaveCount(0);
 await expect(page.getByText("No merchandise matches “hoodie”.")).toBeVisible();
 await shot(page, "4-no-match");
 await page.getByRole("button", { name: "Clear search and filter" }).click();
 await expect(names).toHaveCount(4);
});
