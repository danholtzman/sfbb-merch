import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { uploadArtwork, memberLogin } from "./member-setup";
import credentials from "../fixtures/credentials.json" with { type: "json" };

const logo = (fill: string) => sharp(Buffer.from(`<svg width="600" height="300" xmlns="http://www.w3.org/2000/svg"><text x="300" y="190" font-size="150" font-family="Georgia" font-style="italic" font-weight="700" fill="${fill}" text-anchor="middle">SFBB</text></svg>`)).png().toBuffer();
const tee = (fill: string) => sharp(Buffer.from(`<svg width="600" height="600" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="600" fill="#eff0f3"/><path d="M200 80 L250 65 Q300 95 350 65 L400 80 L530 165 L480 250 L445 228 L445 540 L155 540 L155 228 L120 250 L70 165 Z" fill="${fill}" stroke="#c9ccd3" stroke-width="3"/></svg>`)).png().toBuffer();
async function shot(page: Page, path: string) { await page.waitForFunction(() => [...document.images].every(i => i.complete)); await page.screenshot({ path }); }

// Its own pass: it publishes a season that is open today, which the member shop would show.
test.describe("artwork swaps", { tag: "@artwork-swaps" }, () => {
 test.beforeEach(({ isMobile }) => { test.skip(isMobile, "Merchandise administration is desktop only"); });
 test("shows a dark logo on white merchandise for every design", async ({ page, request }, info) => {
  const origin = "http://127.0.0.1:3100";
  const auth = await request.post("/api/auth/login", { headers: { Origin: origin }, data: { username: "admin", password: credentials.adminPassword } });
  const headers = { Origin: origin, "X-CSRF-Token": (await auth.json()).data.csrfToken };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const season = (await (await request.post("/api/admin/seasons", { headers, data: { name: `Swaps ${randomUUID().slice(0, 6)}`, opensOn: today, closesOn: today, announcement: "", copyFromSeasonId: null, reuseArtwork: false } })).json()).data;
  let style = (await (await request.post(`/api/admin/seasons/${season.id}/catalog`, { headers, data: { name: "Gildan tee", description: "", unitPriceCents: 2500, colors: [{ name: "Navy", hex: "#1D2A5C" }, { name: "White", hex: "#FFFFFF" }], sizes: ["M"] } })).json()).data;
  for (const color of style.colors) {
   const response = await request.post(`/api/admin/styles/${style.id}/blank-photos/front`, { headers, multipart: { file: { name: "front.png", mimeType: "image/png", buffer: await tee(color.hex) }, expectedVersion: String(style.version), colorId: color.id } });
   expect(response.status()).toBe(200); style = (await response.json()).data;
  }
  const suffix = randomUUID().slice(0, 4), lightName = `Logo light ${suffix}`, darkName = `Logo dark ${suffix}`;
  const light = await uploadArtwork(request, headers, await logo("#ffffff"), `${lightName}.png`), dark = await uploadArtwork(request, headers, await logo("#16244f"), `${darkName}.png`);
  expect((await request.post(`/api/admin/seasons/${season.id}/designs/new`, { headers, data: { name: "Classic logo", frontArtworkId: light, backArtworkId: null, offerOnAll: true } })).status()).toBe(200);
  const white = style.colors.find((c: { name: string }) => c.name === "White"), navy = style.colors.find((c: { name: string }) => c.name === "Navy");

  await page.goto("/login"); await page.getByLabel("Username", { exact: true }).fill("admin"); await page.getByLabel("Password", { exact: true }).fill(credentials.adminPassword); await page.getByRole("button", { name: /Sign in/ }).click();
  await page.getByRole("tab", { name: "Merchandise", exact: true }).click();
  await page.getByRole("combobox", { name: "Switch season" }).selectOption(season.id);
  await page.getByRole("button", { name: /Manage merchandise/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Artwork on Navy: same as the designs")).toBeVisible();
  // Any color can have its own placement for every design, without a swap.
  await expect(dialog.getByText("Placement on Navy: same as other colors")).toBeVisible();
  await dialog.getByRole("button", { name: "Placement on Navy" }).click();
  const navyEditor = page.getByRole("dialog", { name: /Artwork preview/ });
  await expect(navyEditor.getByRole("combobox", { name: "Placement scope" })).toHaveValue("colorWide");
  await expect(navyEditor.getByRole("combobox", { name: "Placement scope" }).locator("option:checked")).toHaveText("Navy, every design");
  await navyEditor.getByLabel("Vertical (%)").fill("40"); await navyEditor.getByLabel("Width (%)").fill("30");
  await shot(page, info.outputPath("0-color-placement-editor.png"));
  await navyEditor.getByRole("button", { name: "Save placement" }).click();
  await expect(navyEditor).toBeHidden();
  await expect(dialog.getByText("Placement on Navy: its own")).toBeVisible();
  await dialog.getByText("Placement on Navy: its own").scrollIntoViewIfNeeded();
  await shot(page, info.outputPath("0-color-placement-row.png"));
  await dialog.getByRole("button", { name: "Swap artwork on White" }).click();
  await dialog.getByRole("group", { name: "Swap artwork on White" }).getByRole("button", { name: lightName }).click();
  const chooser = page.getByRole("dialog", { name: "Artwork to use on White" });
  await chooser.getByPlaceholder("Search artwork by name").fill(darkName); await chooser.getByRole("button", { name: darkName }).click(); await chooser.getByRole("button", { name: "Use artwork" }).click();
  const swaps = dialog.getByRole("group", { name: "Artwork on White" });
  await expect(swaps.getByText("1 swap")).toBeVisible();
  await expect(swaps.getByText(darkName)).toBeVisible();
  await swaps.scrollIntoViewIfNeeded();
  await shot(page, info.outputPath("1-manage-colors.png"));

  // The composite on White shows the dark logo; Navy keeps the light one.
  const spec = async (colorId: string) => (await (await request.get(`/api/composites?styleId=${style.id}&designId=${(await (await request.get(`/api/admin/seasons/${season.id}/catalog`)).json()).data.styles[0].designs[0].id}&colorId=${colorId}&side=front`)).json()).data;
  const darkAsset = (await (await request.get("/api/admin/artwork")).json()).data.find((a: { id: string }) => a.id === dark).assetId;
  expect((await spec(white.id)).artworkUrl).toContain(darkAsset);
  expect((await spec(navy.id)).artworkUrl).not.toContain(darkAsset);

  // The dark logo gets its own placement on White, for every design, without moving Navy.
  await expect(swaps.getByText("Placement on White: same as other colors")).toBeVisible();
  await swaps.getByRole("button", { name: "Placement on White" }).click();
  const editor = page.getByRole("dialog", { name: /Artwork preview/ });
  const scope = editor.getByRole("combobox", { name: "Placement scope" });
  await expect(scope).toHaveValue("swap");
  await expect(scope.locator("option:checked")).toHaveText(`White, every design showing ${darkName}`);
  await editor.getByLabel("Vertical (%)").fill("32"); await editor.getByLabel("Width (%)").fill("18");
  await shot(page, info.outputPath("2-swap-placement-editor.png"));
  await editor.getByRole("button", { name: "Save placement" }).click();
  await expect(editor).toBeHidden();
  await expect(swaps.getByText("Placement on White: its own")).toBeVisible();
  await shot(page, info.outputPath("3-manage-own-placement.png"));
  expect((await spec(white.id)).placement).toMatchObject({ y: 32, width: 18 });
  expect((await spec(navy.id)).placement).toMatchObject({ y: 40, width: 30 });

  // Members see the dark logo when they pick White.
  await dialog.getByRole("button", { name: "Done" }).click();
  const latest = (await (await request.get("/api/admin/seasons")).json()).data.find((s: { id: string }) => s.id === season.id);
  expect((await request.post(`/api/admin/seasons/${season.id}/publish`, { headers, data: { expectedVersion: latest.version } })).status()).toBe(200);
  await page.context().clearCookies(); await memberLogin(page);
  const card = page.getByRole("article").filter({ hasText: "Gildan tee" });
  await card.getByRole("button", { name: /White/ }).click();
  await card.getByRole("group", { name: "Product view" }).getByRole("button", { name: "Front design" }).click();
  await expect(card.locator(".design-swatch img")).toHaveAttribute("src", new RegExp(darkAsset));
  // The file has wide transparent margins, but the visible artwork still fills most of the swatch, centered.
  const painted = await card.locator(".design-swatch img").evaluate(async node => {
   const img = node as HTMLImageElement; await img.decode();
   const canvas = document.createElement("canvas"); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
   const context = canvas.getContext("2d")!; context.drawImage(img, 0, 0);
   const { data } = context.getImageData(0, 0, canvas.width, canvas.height), columns: number[] = [];
   for (let i = 3; i < data.length; i += 4) if (data[i] > 40) columns.push(((i - 3) / 4) % canvas.width);
   const left = columns.reduce((a, b) => Math.min(a, b)), right = columns.reduce((a, b) => Math.max(a, b)) + 1;
   const box = img.getBoundingClientRect(), swatch = img.parentElement!.getBoundingClientRect(), at = (x: number) => (box.left + x / canvas.width * box.width - swatch.left) / swatch.width;
   return { left: at(left), right: at(right) };
  });
  expect(painted.left).toBeCloseTo(0.06, 1); expect(painted.right).toBeCloseTo(0.94, 1); expect(painted.right - painted.left).toBeGreaterThan(0.84);
  await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: info.outputPath("5-shop-front-design.png") });
  await card.getByRole("group", { name: "Product view" }).getByRole("button", { name: "Front", exact: true }).click();
  await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(800);
  await card.screenshot({ path: info.outputPath("4-shop-white.png") });
 });
});
