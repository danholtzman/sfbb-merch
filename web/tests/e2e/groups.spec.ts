import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";
import credentials from "../fixtures/credentials.json" with { type: "json" };
import { memberFixture, memberLogin, uploadArtwork } from "./member-setup";

const shots = process.env.GROUP_SHOTS;
async function shot(page: Page, name: string) { if (shots) { await page.waitForLoadState("networkidle"); await expect(page.locator(".preview-spinner")).toHaveCount(0); await page.waitForFunction(() => [...document.images].every(i => i.complete)); await page.screenshot({ path: `${shots}/${name}.png` }); } }
const tee = (hex: string) => sharp(Buffer.from(`<svg width="600" height="600" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="600" fill="#eff0f3"/><path d="M205 80 Q300 130 395 80 L525 165 L478 245 L440 222 L440 540 L160 540 L160 222 L122 245 L75 165 Z" fill="${hex}"/></svg>`)).png().toBuffer();
const crest = () => sharp(Buffer.from(`<svg width="300" height="300" xmlns="http://www.w3.org/2000/svg"><circle cx="150" cy="150" r="130" fill="none" stroke="#f6c244" stroke-width="12"/><text x="150" y="172" text-anchor="middle" font-family="Arial" font-weight="900" font-size="74" fill="#fff">SFBB</text></svg>`)).png().toBuffer();
type Item = { id: string; version: number; colors: Array<{ id: string; name: string; hex: string }> };

// Its own pass: it publishes a season for the member shop.
test.describe("merchandise groups", { tag: "@groups" }, () => {
 test("groups two cuts into one card that follows the chosen color", async ({ page, request, isMobile }) => {
  test.setTimeout(120000);
  const { season, headers } = await memberFixture(request), art = await uploadArtwork(request, headers, await crest(), "crest.png");
  const make = async (name: string, unitPriceCents: number, colors: Array<[string, string]>, sizes: string[], manufacturerUrl: string) => {
   const blankPhotos = [];
   for (const [colorPosition, [, hex]] of colors.entries()) {
    const response = await request.post("/api/admin/blank-photos", { headers, multipart: { file: { name: "tee.png", mimeType: "image/png", buffer: await tee(hex) } } }); expect(response.status()).toBe(200);
    const photo = (await response.json()).data; blankPhotos.push({ colorPosition, side: "front", assetId: photo.assetId ?? photo.id });
   }
   const response = await request.post(`/api/admin/seasons/${season.id}/catalog`, { headers, data: { name, description: `${name} in soft cotton.`, unitPriceCents, manufacturerUrl, colors: colors.map(([name, hex]) => ({ name, hex })), sizes, designs: [{ name: "Club crest", frontArtworkId: art, backArtworkId: null }], blankPhotos } });
   expect(response.status(), await response.text()).toBe(200); return (await response.json()).data as Item;
  };
  const a = await make("Band tee, Cut A", 2500, [["Blue", "#1B4FC4"], ["Green", "#1F6B45"], ["Black", "#1D1F23"]], ["S", "M", "3XL"], "https://example.com/cut-a");
  const b = await make("Band tee, Cut B", 2700, [["Red", "#B3202C"], ["Black", "#1D1F23"]], ["XS", "S", "M"], "https://example.com/cut-b");
  if (isMobile) {
   const response = await request.post(`/api/admin/seasons/${season.id}/groups`, { headers, data: { name: "Band tees", styleIds: [a.id, b.id], colorIds: [a.colors[0].id, a.colors[1].id, b.colors[0].id, b.colors[1].id] } }); expect(response.status()).toBe(200);
  } else {
   await page.goto("/login"); await page.getByLabel("Username", { exact: true }).fill("admin"); await page.getByLabel("Password", { exact: true }).fill(credentials.adminPassword); await page.getByRole("button", { name: /Sign in/ }).click();
   await page.getByRole("tab", { name: "Merchandise", exact: true }).click(); await page.getByRole("combobox", { name: "Switch season" }).selectOption(season.id);
   await page.getByRole("button", { name: "Group items" }).click();
   const dialog = page.getByRole("dialog", { name: "Group items into one shop card" });
   await dialog.getByLabel("Group name").fill("Band tees");
   await dialog.getByRole("checkbox", { name: /Band tee, Cut A/ }).check(); await dialog.getByRole("checkbox", { name: /Band tee, Cut B/ }).check();
   // Black comes from the first item until another is picked.
   const source = dialog.getByRole("group", { name: "Item for Black" });
   await expect(source.getByRole("button", { name: "Band tee, Cut A" })).toHaveAttribute("aria-pressed", "true");
   await source.getByRole("button", { name: "Band tee, Cut B" }).click();
   await expect(source.getByRole("button", { name: "Band tee, Cut B" })).toHaveAttribute("aria-pressed", "true");
   // Move Red ahead of Black with the keyboard, then drag it back and forth.
   const order = () => dialog.locator(".group-colors li > strong").allTextContents();
   expect(await order()).toEqual(["Blue", "Green", "Black", "Red"]);
   await dialog.getByRole("button", { name: "Reorder Red" }).press("ArrowUp"); expect(await order()).toEqual(["Blue", "Green", "Red", "Black"]);
   await dialog.getByRole("button", { name: "Reorder Red" }).scrollIntoViewIfNeeded();
   const from = (await dialog.getByRole("button", { name: "Reorder Red" }).boundingBox())!, to = (await dialog.getByRole("button", { name: "Reorder Green" }).boundingBox())!;
   await page.mouse.move(from.x + 8, from.y + 10); await page.mouse.down(); await page.mouse.move(to.x + 8, to.y - 2, { steps: 5 }); await page.mouse.up();
   expect(await order()).toEqual(["Blue", "Red", "Green", "Black"]);
   await dialog.getByRole("button", { name: "Reorder Red" }).press("ArrowDown");
   const preview = dialog.getByRole("complementary", { name: "Shop preview" });
   await preview.getByRole("button", { name: "Red" }).click(); await expect(preview.getByRole("heading", { name: "Band tee, Cut B" })).toBeVisible();
   await shot(page, "1-group-dialog");
   await dialog.getByRole("button", { name: "Save group" }).click(); await expect(dialog).toBeHidden();
   const box = page.getByRole("region", { name: "Group Band tees" });
   await expect(box.getByRole("article")).toHaveCount(2); await expect(box.getByText("shown from Band tee, Cut B")).toBeVisible();
   await box.scrollIntoViewIfNeeded(); await shot(page, "2-merchandise-list");
   await box.getByRole("button", { name: "Preview", exact: true }).first().click(); await expect(box.getByRole("combobox", { name: "Preview color" })).toBeVisible();
   await page.getByRole("searchbox", { name: "Search merchandise" }).fill("band tees"); await expect(page.locator(".style-section")).toHaveCount(2);
   await page.context().clearCookies();
  }
  await memberLogin(page);
  const card = page.locator("article.product", { has: page.getByRole("link", { name: /manufacturer/ }) });
  await expect(card).toHaveCount(1);
  expect(await card.locator(".swatch").evaluateAll(all => all.map(s => s.getAttribute("aria-label")))).toEqual(["Blue", "Green", "Red", "Black"]);
  await expect(card.getByRole("heading")).toHaveText("Band tee, Cut A"); await expect(card.locator(".product-head strong")).toHaveText("$25.00");
  const link = card.getByRole("link", { name: /manufacturer/ }); await expect(link).toHaveAttribute("href", "https://example.com/cut-a");
  await card.scrollIntoViewIfNeeded(); await shot(page, "3-shop-blue");
  // A size both cuts have stays chosen.
  await card.getByRole("combobox", { name: "Size" }).selectOption({ label: "M" }); await card.getByRole("button", { name: "Red" }).click();
  await expect(card.getByRole("heading")).toHaveText("Band tee, Cut B"); await expect(card.locator(".product-head strong")).toHaveText("$27.00"); await expect(link).toHaveAttribute("href", "https://example.com/cut-b");
  await expect(card.getByRole("combobox", { name: "Size" }).locator("option:checked")).toHaveText("M"); await expect(card.locator(".color-notice")).toBeEmpty();
  await card.getByRole("button", { name: "Add +", exact: true }).click(); await expect(card.getByText("1 added to your bag.")).toBeVisible();
  // A size only the first cut has is cleared, and the card says so.
  await card.getByRole("button", { name: "Blue" }).click(); await card.getByRole("combobox", { name: "Size" }).selectOption({ label: "3XL" }); await card.getByRole("button", { name: "Black" }).click();
  await expect(card.locator(".color-notice")).toHaveText("Black doesn’t come in 3XL. Select another size."); await expect(card.getByRole("combobox", { name: "Size" })).toHaveValue("");
  await expect(card.getByRole("heading")).toHaveText("Band tee, Cut B"); await shot(page, isMobile ? "5-phone" : "4-shop-size-notice");
  await page.locator(isMobile ? ".bag-bar" : ".cart-button").click(); await expect(page.getByRole("dialog", { name: "Your bag" }).getByRole("heading", { name: "Band tee, Cut B" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
 });
});
