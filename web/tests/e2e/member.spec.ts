import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { test, expect } from "@playwright/test";
import { memberFixture, memberLogin, addShirt } from "./member-setup";
test.describe("member ordering", { tag: "@member-ui" }, () => {
 test("back view requires a back shirt photo for the selected color, rather than back artwork alone",async({page,request})=>{
  const fixture=await memberFixture(request);
  const before=(await(await request.get(`/api/admin/seasons/${fixture.season.id}/catalog`)).json()).data;
  const updated=await request.patch(`/api/admin/styles/${fixture.style.id}/colors`,{headers:fixture.headers,data:{expectedVersion:before.styles[0].version,colors:[{id:fixture.style.colors[0].id,name:"Blue",hex:"#1247ED"},{name:"Black",hex:"#000000"}]}});expect(updated.ok()).toBe(true);
  // Remove the back photo the fixture shares across colors, so only Blue gets one.
  const removed=await request.delete(`/api/admin/styles/${fixture.style.id}/blank-photos/back`,{headers:fixture.headers,data:{expectedVersion:(await updated.json()).data.version,colorId:null}});expect(removed.ok()).toBe(true);const style=(await removed.json()).data;
  const png=await sharp({create:{width:40,height:60,channels:4,background:"blue"}}).png().toBuffer();
  expect((await request.post(`/api/admin/styles/${style.id}/blank-photos/back`,{headers:fixture.headers,multipart:{file:{name:"back.png",mimeType:"image/png",buffer:png},expectedVersion:String(style.version),colorId:style.colors[0].id}})).ok()).toBe(true);
  await memberLogin(page);const card=page.getByRole("article").first();
  await expect(card.getByRole("button",{name:"Back",exact:true})).toBeVisible();await card.getByRole("button",{name:"Back",exact:true}).click();await expect(card.getByRole("img",{name:/back in Blue/})).toBeVisible();
  await card.getByRole("button",{name:"Black",exact:true}).click();await expect(card.getByRole("button",{name:"Back",exact:true})).toHaveCount(0);await expect(card.getByRole("img",{name:/front in Black/})).toBeVisible();
  await card.getByRole("button",{name:"Blue",exact:true}).click();await expect(card.getByRole("button",{name:"Back",exact:true})).toBeVisible();
 });
 test("optional email submits with checkout while the disabled service still completes the order", async ({ page, request }) => {
  await memberFixture(request); await memberLogin(page); await addShirt(page);
  // Exercise the enabled form without sending external mail from the test server.
  await page.route("**/api/member/catalog", async route => {
   const response = await route.fetch(), body = await response.json();
   await route.fulfill({ response, json: { ...body, data: { ...body.data, confirmationEmailsEnabled: true } } });
  });
  await page.getByRole("button", { name: /Bag 1/ }).click(); await page.getByRole("button", { name: "Continue to checkout" }).click();
  await page.getByLabel("Full name", { exact: true }).fill("Email Member");
  await expect(page.locator("#confirmation-email-help")).toContainText("Email addresses are not stored.");
  await page.getByLabel("Confirmation email (optional)", { exact: true }).fill("member@example.com");
  let lost = false;
  await page.route("**/api/orders", async route => {
   if (route.request().method() === "POST" && !lost) { lost = true; await route.fetch(); await route.abort("failed"); }
   else await route.continue();
  });
  const submitted = page.waitForRequest(req => req.url().endsWith("/api/orders") && req.method() === "POST");
  await page.getByRole("button", { name: "Place order" }).click();
  expect((await submitted).postDataJSON().confirmationEmail).toBe("member@example.com");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("try again");
  expect(await page.evaluate(() => sessionStorage.getItem("sfbb:cart"))).not.toContain("member@example.com");
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByTestId("order-code")).toBeVisible();
 });
 test("single-set checkout, copy, lookup, edit, cancel and restore preserve one order", async ({ page, request }, info) => {
  const fixture = await memberFixture(request); await memberLogin(page);
  const card = page.getByRole("article").first(); await expect(card.getByRole("combobox", { name: "Design" })).toHaveCount(0);
  await card.getByRole("button", { name: "Add +", exact: true }).click(); await expect(card.getByRole("alert")).toContainText("size");
  await addShirt(page, "2"); await addShirt(page);
  await page.getByRole("button", { name: /Bag 3/ }).click(); const bag = page.getByRole("dialog", { name: "Your bag" }); await expect(bag).toBeVisible(); await expect(bag.getByText("$75.00", { exact: true })).toBeVisible();
  await bag.getByRole("button", { name: "Continue to checkout" }).click(); const checkout = page.getByRole("dialog", { name: "Checkout" }); await checkout.getByLabel("Full name", { exact: true }).fill("Browser Member"); await checkout.getByLabel("Member note", { exact: true }).fill("Thanks!");
  await checkout.getByRole("button", { name: "Place order" }).click(); const confirmation = page.getByRole("dialog", { name: "You're on the list." }); await expect(confirmation).toBeVisible();
  const code = await confirmation.getByTestId("order-code").innerText(); expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => { (window as unknown as { copied: string }).copied = value; } } }); });
  await confirmation.getByRole("button", { name: "Copy order code" }).click(); expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(code);
  await page.screenshot({ path: info.outputPath("confirmation.png"), fullPage: true }); await confirmation.getByRole("button", { name: "Return to shop" }).click();
  await page.getByRole("link", { name: "Find my order" }).click(); const lookup = page.getByRole("dialog", { name: "Find my order" }); await lookup.getByLabel("Order code", { exact: true }).fill(code.toLowerCase()); await lookup.getByRole("button", { name: "Look up order" }).click();
  const details = page.getByRole("dialog", { name: "Browser Member’s order" }); await expect(details).toBeVisible(); await expect(details.getByText(fixture.season.name, { exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Edit order", exact: true }).click(); await expect(page).toHaveURL(/\/shop$/); await expect(page.getByRole("dialog", { name: "Your bag" })).toBeVisible();
  await page.getByRole("dialog").getByRole("spinbutton", { name: /Quantity for/ }).fill("4"); await page.getByRole("dialog").getByRole("button", { name: "Continue to checkout" }).click(); await page.getByRole("dialog").getByLabel("Full name", { exact: true }).fill("Revised Member"); await page.getByRole("button", { name: "Save order changes" }).click(); await expect(page.getByTestId("order-code")).toHaveText(code);
  await page.getByRole("button", { name: "Return to shop" }).click(); await page.getByRole("link", { name: "Find my order" }).click(); await page.getByLabel("Order code", { exact: true }).fill(code); await page.getByRole("button", { name: "Look up order" }).click();
  await page.getByRole("button", { name: "Cancel order", exact: true }).click(); await page.getByRole("button", { name: `Yes, cancel order ${code}` }).click(); await expect(page.getByRole("dialog").getByText("Cancelled", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Restore order", exact: true }).click(); await expect(page.getByRole("dialog").getByText("Open", { exact: true })).toBeVisible();
  const orders = (await (await request.get(`/api/admin/orders?seasonId=${fixture.season.id}`)).json()).data; expect(orders).toHaveLength(1); expect(orders[0]).toMatchObject({ code, fullName: "Revised Member", amountOwedCents: 10000 });
 });
 test("catalog refresh changes bag prices before confirmation and stale edit keeps unsaved inputs", async ({ page, request }) => {
  const fixture = await memberFixture(request); await memberLogin(page); await addShirt(page);
  expect((await request.patch(`/api/admin/styles/${fixture.style.id}/price`, { headers: fixture.headers, data: { expectedVersion: fixture.style.version, unitPriceCents: 3200 } })).status()).toBe(200);
  await page.getByRole("button", { name: /Bag 1/ }).click(); await page.getByRole("button", { name: "Continue to checkout" }).click(); await expect(page.getByRole("dialog").getByRole("alert")).toContainText("changed"); await expect(page.getByRole("dialog").getByText("$32.00", { exact: true }).last()).toBeVisible();
  await page.getByRole("button", { name: "Continue to checkout" }).click(); await page.getByLabel("Full name", { exact: true }).fill("Stale Member"); await page.getByRole("button", { name: "Place order" }).click(); const code = await page.getByTestId("order-code").innerText(); await page.getByRole("button", { name: "Return to shop" }).click();
  await page.getByRole("link", { name: "Find my order" }).click(); await page.getByLabel("Order code", { exact: true }).fill(code); await page.getByRole("button", { name: "Look up order" }).click(); await page.getByRole("button", { name: "Edit order", exact: true }).click();
  const orders = (await (await request.get(`/api/admin/orders?seasonId=${fixture.season.id}`)).json()).data;
  expect((await request.patch(`/api/admin/orders/${orders[0].id}`, { headers: fixture.headers, data: { expectedVersion: orders[0].version, fullName: "Admin revision", note: "", lines: orders[0].lines.map((l: { id: string; styleId: string; designId: string; colorId: string; sizeId: string; quantity: number; unitPriceCents: number }) => ({ originalLineId: l.id, styleId: l.styleId, designId: l.designId, colorId: l.colorId, sizeId: l.sizeId, quantity: l.quantity, unitPriceCents: l.unitPriceCents })) } })).status()).toBe(200);
  await page.getByRole("button", { name: "Continue to checkout" }).click(); await page.getByLabel("Full name", { exact: true }).fill("My unsaved name"); await page.getByRole("button", { name: "Save order changes" }).click(); await expect(page.getByRole("dialog").getByRole("alert")).toContainText("changed"); await expect(page.getByLabel("Full name", { exact: true })).toHaveValue("My unsaved name");
 });
});
test.describe("member safeguards", { tag: "@member-ui" }, () => {
 test("preview bag supports one set while checkout stays disabled", async ({ page, request }) => {
  const fixture = await memberFixture(request); const auth = await page.request.post("/api/auth/login", { headers: { Origin: "http://127.0.0.1:3100" }, data: { username: "admin", password: (await import("../fixtures/credentials.json", { with: { type: "json" } })).default.adminPassword } }); expect(auth.status()).toBe(200);
  await page.goto(`/shop?previewSeasonId=${fixture.season.id}`); await expect(page.getByText("Preview only — checkout unavailable", { exact: true })).toBeVisible(); await addShirt(page); await page.getByRole("button", { name: /Bag 1/ }).click(); await expect(page.getByRole("button", { name: "Continue to checkout" })).toBeDisabled();
 });
 test("admins switch the shop between the live season and a preview of any season", async ({ page, request }) => {
  const fixture = await memberFixture(request);
  const draftName = `Draft ${randomUUID().slice(0, 8)}`;
  const created = await request.post("/api/admin/seasons", { headers: fixture.headers, data: { name: draftName, opensOn: "2099-03-01", closesOn: "2099-03-31", announcement: "", copyFromSeasonId: fixture.season.id, reuseArtwork: false } }); expect(created.status()).toBe(200); const draft = (await created.json()).data;
  // Members never see the admin bar.
  await memberLogin(page); await expect(page.getByRole("heading", { name: fixture.season.name })).toBeVisible(); await expect(page.getByTestId("admin-shop-bar")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click(); await page.waitForURL("**/login"); await page.getByLabel("Username", { exact: true }).fill("admin"); await page.getByLabel("Password", { exact: true }).fill((await import("../fixtures/credentials.json", { with: { type: "json" } })).default.adminPassword); await page.getByRole("button", { name: /Sign in/ }).click(); await page.waitForURL("**/admin");
  // The sidebar card previews the selected season in one click.
  await page.getByLabel("Switch season").selectOption({ label: draftName }); await page.getByTestId("season-context").getByRole("link", { name: "Preview shop ↗" }).click();
  await page.waitForURL(`**/shop?previewSeasonId=${draft.id}`); const bar = page.getByTestId("admin-shop-bar");
  await expect(page.getByRole("heading", { name: draftName })).toBeVisible(); await expect(page.getByText("Preview only — checkout unavailable", { exact: true })).toBeVisible(); await expect(bar).toContainText(`Members see ${fixture.season.name}.`);
  // The bar switches back to the live shop without going through admin.
  await bar.getByLabel("Show the shop for").selectOption({ label: `${fixture.season.name} · Live` }); await page.waitForURL(url => url.pathname === "/shop" && !url.search);
  await expect(page.getByRole("heading", { name: fixture.season.name })).toBeVisible(); await expect(bar).toContainText("This is what members see."); await expect(page.getByText("Preview only — checkout unavailable", { exact: true })).toHaveCount(0);
  await bar.getByLabel("Show the shop for").selectOption({ label: `${draftName} · Draft` }); await page.waitForURL(`**/shop?previewSeasonId=${draft.id}`); await expect(page.getByRole("heading", { name: draftName })).toBeVisible();
  // Edit merchandise opens admin on the season being shown.
  await bar.getByRole("link", { name: "Edit merchandise →" }).click(); await page.waitForURL("**/admin?**");
  await expect(page.getByLabel("Switch season")).toHaveValue(draft.id); await expect(page.getByRole("tab", { name: "Merchandise" })).toHaveAttribute("aria-selected", "true");
 });
 test("fractional quantities, lookup errors, locked orders, session isolation, and lost-response retry", async ({ page, request }) => {
  const fixture = await memberFixture(request); await memberLogin(page); const card = page.getByRole("article").first(); await card.getByRole("combobox", { name: "Size" }).selectOption({ label: "L" }); await card.getByRole("spinbutton", { name: "Qty" }).fill("1.5"); await card.getByRole("button", { name: "Add +", exact: true }).click(); await expect(card.getByRole("alert")).toContainText("whole number");
  await addShirt(page); await page.reload(); await page.getByRole("button", { name: /Bag 1/ }).click(); await page.getByRole("button", { name: "Continue to checkout" }).click(); await page.getByLabel("Full name", { exact: true }).fill("Retry Member");
  let lost = false; await page.route("**/api/orders", async route => { if (route.request().method() === "POST" && !lost) { lost = true; await route.fetch(); await route.abort("failed"); } else await route.continue(); });
  await page.getByRole("button", { name: "Place order" }).click(); await expect(page.getByRole("dialog").getByRole("alert")).toContainText("try again"); await page.getByRole("button", { name: "Place order" }).click(); const code = await page.getByTestId("order-code").innerText();
  const orders = (await (await request.get(`/api/admin/orders?seasonId=${fixture.season.id}`)).json()).data; expect(orders).toHaveLength(1); await page.getByRole("button", { name: "Return to shop" }).click();
  expect((await request.patch(`/api/admin/orders/${orders[0].id}/progress`, { headers: fixture.headers, data: { expectedVersion: orders[0].version, progress: "DELIVERED_UNPAID" } })).status()).toBe(200);
  await page.getByRole("link", { name: "Find my order" }).click(); await page.getByLabel("Order code", { exact: true }).fill("ZZZ999"); await page.getByRole("button", { name: "Look up order" }).click(); await expect(page.getByRole("dialog").getByRole("alert")).toContainText("not found");
  await page.getByLabel("Order code", { exact: true }).fill(code); await page.getByRole("button", { name: "Look up order" }).click(); await expect(page.getByRole("dialog").getByText("Delivered · unpaid", { exact: true })).toBeVisible(); await expect(page.getByRole("button", { name: "Edit order", exact: true })).toHaveCount(0); await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("link", { name: "Season shop" }).click(); await addShirt(page); const saved = await page.evaluate(() => sessionStorage.getItem("sfbb:cart")); await page.getByRole("button", { name: "Sign out", exact: true }).click(); await expect(page).toHaveURL(/\/login$/); await memberLogin(page); await page.evaluate(raw => sessionStorage.setItem("sfbb:cart", raw!), saved); await page.reload(); await expect(page.getByRole("button", { name: /Bag 0/ })).toBeVisible();
 });
});
test.describe("bag refresh", { tag: "@member-ui" }, () => {
 test("reloaded price changes are announced and catalogue removal events clear unsent lines", async ({ page, request }) => {
  const fixture = await memberFixture(request); await memberLogin(page); await addShirt(page);
  expect((await request.patch(`/api/admin/styles/${fixture.style.id}/price`, { headers: fixture.headers, data: { expectedVersion: fixture.style.version, unitPriceCents: 3000 } })).status()).toBe(200);
  await page.reload(); await page.getByRole("button", { name: /Bag 1/ }).click(); await expect(page.getByRole("dialog").getByRole("alert")).toContainText("changed");
  await page.evaluate(({ seasonId, styleId }) => window.dispatchEvent(new CustomEvent("sfbb:catalog-change", { detail: { seasonId, styleId, deletedStyleId: styleId } })), { seasonId: fixture.season.id, styleId: fixture.style.id });
  await expect(page.getByRole("dialog").getByText("Your bag is empty.")).toBeVisible();
 });
});
test.describe("bag quantity validation", { tag: "@member-ui" }, () => {
 test("invalid bag quantity stays editable with an inline error", async ({ page, request }) => {
  await memberFixture(request); await memberLogin(page); await addShirt(page); await page.getByRole("button", { name: /Bag 1/ }).click();
  const bag = page.getByRole("dialog", { name: "Your bag" }); await bag.getByRole("spinbutton", { name: /Quantity for/ }).fill("1.5"); await expect(bag.getByRole("alert")).toContainText("whole number"); await expect(bag).toBeVisible(); await bag.getByRole("spinbutton", { name: /Quantity for/ }).fill("2"); await expect(bag.getByText("$50.00", { exact: true })).toBeVisible();
 });
});
test.describe("restored page session", { tag: "@member-ui" }, () => {
 test("a restored page reloads when the shared login has a different verified session", async ({ page, request }) => {
  await memberFixture(request); await memberLogin(page); await addShirt(page);
  const auth = (await (await page.request.get("/api/auth/session")).json()).data;
  expect((await page.request.post("/api/auth/logout", { headers: { Origin: "http://127.0.0.1:3100", "X-CSRF-Token": auth.csrfToken } })).status()).toBe(200);
  const credentials = (await import("../fixtures/credentials.json", { with: { type: "json" } })).default;
  expect((await page.request.post("/api/auth/login", { headers: { Origin: "http://127.0.0.1:3100" }, data: { username: "user", password: credentials.memberPassword } })).status()).toBe(200);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(page.getByRole("button", { name: /Bag 0/ })).toBeVisible();
 });
});
test.describe("size prices and pinned bag", { tag: "@member-ui" }, () => {
 test("a size's own price shows in the shop and is charged, and the bag stays in view while scrolling", async ({ page, request, isMobile }, info) => {
  const fixture = await memberFixture(request);
  const style = (await (await request.get(`/api/admin/seasons/${fixture.season.id}/catalog`)).json()).data.styles[0];
  const saved = await request.patch(`/api/admin/styles/${style.id}/sizes`, { headers: fixture.headers, data: { expectedVersion: style.version, sizes: [...style.sizes.map((s: { id: string; label: string }) => ({ id: s.id, label: s.label, priceCents: null })), { label: "5XL", priceCents: style.unitPriceCents + 300 }] } });
  expect(saved.status()).toBe(200);
  const price = (cents: number) => `$${(cents / 100).toFixed(2)}`, big = price(style.unitPriceCents + 300);
  await memberLogin(page);
  const card = page.getByRole("article").first();
  await expect(card.getByRole("heading", { level: 3 }).locator("xpath=..")).toContainText(`From ${price(style.unitPriceCents)}`);
  await card.getByRole("combobox", { name: "Size" }).selectOption({ label: `5XL · ${big}` });
  await card.getByRole("button", { name: "Add +", exact: true }).click();
  await expect(card.getByRole("status")).toHaveText("1 added to your bag.");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bagButton = page.getByRole("button", { name: /Bag 1/ });
  await expect(bagButton).toContainText(big); await expect(bagButton).toBeInViewport();
  if (isMobile) expect((await bagButton.boundingBox())!.y).toBeGreaterThan(page.viewportSize()!.height / 2);
  await page.screenshot({ path: info.outputPath("size-price-bag.png") });
  await bagButton.click(); const bag = page.getByRole("dialog", { name: "Your bag" });
  await expect(bag).toContainText(`5XL · ${big} each`);
  await page.getByRole("button", { name: "Continue to checkout" }).click(); await page.getByLabel("Full name", { exact: true }).fill("Size Price Member"); await page.getByRole("button", { name: "Place order", exact: true }).click();
  const code = await page.getByTestId("order-code").textContent();
  const orders = (await (await request.get(`/api/admin/orders?seasonId=${fixture.season.id}`)).json()).data;
  expect(orders.find((o: { code: string }) => o.code === code).lines[0]).toMatchObject({ sizeLabel: "5XL", unitPriceCents: style.unitPriceCents + 300 });
 });
 test("members can zoom in on a product preview, drag around it and switch sides", async ({ page, request }, info) => {
  await memberFixture(request); await memberLogin(page);
  const card = page.getByRole("article").first();
  await card.getByRole("button", { name: /^Zoom in on .* front in / }).click();
  const zoom = page.getByRole("dialog").filter({ has: page.getByTestId("zoom-frame") }); await expect(zoom).toBeVisible();
  const frame = zoom.getByTestId("zoom-frame"); await expect(zoom.getByRole("img", { name: / front in / })).toBeVisible();
  await expect(frame).toHaveAttribute("data-scale", "1.00"); await expect(zoom.getByRole("button", { name: "Zoom out" })).toBeDisabled();
  // A tap zooms in on that spot, and a drag then moves the close-up without zooming back out.
  const box = (await frame.boundingBox())!; await frame.click({ position: { x: box.width / 2, y: box.height / 3 } });
  await expect(frame).toHaveAttribute("data-scale", "2.50"); await expect(zoom.getByText("250%", { exact: true })).toBeVisible();
  const transform = () => zoom.locator(".zoom-content").evaluate(el => (el as HTMLElement).style.transform);
  const before = await transform();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { steps: 5 }); await page.mouse.up();
  await expect(frame).toHaveAttribute("data-scale", "2.50"); expect(await transform()).not.toBe(before);
  await page.screenshot({ path: info.outputPath("zoomed.png") });
  await zoom.getByRole("button", { name: "Zoom in", exact: true }).click(); await expect(frame).toHaveAttribute("data-scale", "3.75");
  await zoom.getByRole("button", { name: "Reset" }).click(); await expect(frame).toHaveAttribute("data-scale", "1.00");
  await zoom.getByRole("button", { name: "Zoom in", exact: true }).click(); await zoom.getByRole("button", { name: "Back", exact: true }).click();
  await expect(zoom.getByRole("img", { name: / back in / })).toBeVisible(); await expect(frame).toHaveAttribute("data-scale", "1.00");
  await zoom.getByRole("button", { name: "Close dialog" }).click(); await expect(zoom).toHaveCount(0);
  // The card keeps the side last viewed in the zoom.
  await expect(card.getByRole("img", { name: / back in / })).toBeVisible();
 });
 test("a newly picked view keeps the previous image under a spinner until it loads, and zoom loads the full-resolution original", async ({ page, request }) => {
  await memberFixture(request); await memberLogin(page);
  const card = page.getByRole("article").first(), front = card.getByRole("img", { name: / front in / });
  await expect(front.locator("image[data-blank]")).toHaveAttribute("href", /\?size=preview$/);
  await expect(card.getByTestId("preview-spinner")).toHaveCount(0);
  let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/api\/composites\?.*side=back/, async route => { await held; await route.continue(); });
  const frontPhoto = await front.locator("image[data-blank]").getAttribute("href"), preview = card.locator("svg.composite-svg");
  await card.getByRole("button", { name: "Back", exact: true }).click();
  // The front photo stays in view, faded, under a spinner while the back loads.
  await expect(preview).toHaveClass(/is-updating/); await expect(preview).toHaveAttribute("aria-busy", "true");
  await expect(preview.locator("image[data-blank]")).toHaveAttribute("href", frontPhoto!);
  await expect(card.getByTestId("preview-spinner")).toBeVisible();
  release();
  await expect(preview).not.toHaveClass(/is-updating/); await expect(preview.locator("image[data-blank]")).not.toHaveAttribute("href", frontPhoto!);
  await expect(card.getByTestId("preview-spinner")).toHaveCount(0);
  await page.unroute(/\/api\/composites/);
  // Zoom swaps in the original image, with no size reduction.
  await card.getByRole("button", { name: /^Zoom in on .* back in / }).click();
  const zoom = page.getByRole("dialog").filter({ has: page.getByTestId("zoom-frame") });
  await expect(zoom.locator("image[data-blank]")).toHaveAttribute("href", /^\/api\/assets\/[a-f0-9-]+$/);
  await expect(zoom.locator("image[data-artwork]")).toHaveAttribute("href", /^\/api\/assets\/[a-f0-9-]+$/);
  await expect(zoom.getByTestId("preview-spinner")).toHaveCount(0);
 });
 test("images are cacheable, and the preview size is a smaller WebP copy", async ({ request }) => {
  const fixture = await memberFixture(request);
  const design = (await (await request.get(`/api/admin/seasons/${fixture.season.id}/catalog`)).json()).data.styles.find((s: { id: string }) => s.id === fixture.style.id).designs[0];
  const original = await request.get(`/api/assets/${design.frontAssetId}`), preview = await request.get(`/api/assets/${design.frontAssetId}?size=preview`);
  expect(original.headers()["content-type"]).toBe("image/png"); expect(preview.headers()["content-type"]).toBe("image/webp");
  for (const response of [original, preview]) expect(response.headers()["cache-control"]).toBe("private, max-age=31536000, immutable");
  expect((await request.get(`/api/assets/${design.frontAssetId}?size=huge`)).status()).toBe(422);
 });
 test("the shop says artwork size and placement are approximate when an item carries artwork", async ({ page, request }, info) => {
  const fixture = await memberFixture(request), suffix = randomUUID().slice(0, 6), note = page.getByText("The size and placement of artwork and logos are approximate");
  const type = await request.post("/api/admin/merch-types", { headers: fixture.headers, data: { name: `Pin ${suffix}`, supportsArtwork: false } }); expect(type.status()).toBe(200);
  const pin = await request.post(`/api/admin/seasons/${fixture.season.id}/catalog`, { headers: fixture.headers, data: { name: "Lapel pin", description: "Enamel", unitPriceCents: 500, typeId: (await type.json()).data.id, colors: [{ name: "Gold", hex: "#D9A21B" }], sizes: ["One size"] } }); expect(pin.status()).toBe(200);
  await memberLogin(page); await expect(page.getByRole("tab")).toHaveCount(3); await expect(note).toHaveCount(1); await expect(note).toBeInViewport();
  await page.screenshot({ path: info.outputPath("artwork-disclaimer.png") });
  // A season of items without artwork has nothing to disclaim.
  const catalog = (await (await request.get(`/api/admin/seasons/${fixture.season.id}/catalog`)).json()).data, style = catalog.styles.find((s: { id: string }) => s.id === fixture.style.id);
  expect((await request.delete(`/api/admin/styles/${style.id}`, { headers: fixture.headers, data: { expectedVersion: style.version } })).status()).toBe(200);
  await page.reload(); await expect(page.getByRole("heading", { name: "Lapel pin" })).toBeVisible(); await expect(note).toHaveCount(0);
 });
 test("design tabs show each side's artwork on the chosen color, and zoom with it", async ({ page, request }) => {
  const fixture = await memberFixture(request); await memberLogin(page);
  const card = page.getByRole("article").first(), color = fixture.style.colors[0];
  // Cards still open on the front photo.
  await expect(card.getByRole("button", { name: "Front", exact: true })).toHaveAttribute("aria-pressed", "true");
  await card.getByRole("button", { name: "Front design", exact: true }).click();
  const front = card.getByRole("img", { name: `${fixture.style.name} front design on ${color.name}` });
  await expect(front).toBeVisible(); await expect(front).toHaveCSS("background-color", hexToRgb(color.hex));
  const design = (await (await request.get(`/api/admin/seasons/${fixture.season.id}/catalog`)).json()).data.styles.find((s: { id: string }) => s.id === fixture.style.id).designs[0];
  await expect(front.locator("img")).toHaveAttribute("src", `/api/assets/${design.frontAssetId}?size=preview`);
  await card.getByRole("button", { name: "Back design", exact: true }).click();
  await expect(card.getByRole("img", { name: `${fixture.style.name} back design on ${color.name}` }).locator("img")).toHaveAttribute("src", `/api/assets/${design.backAssetId}?size=preview`);
  await card.getByRole("button", { name: /^Zoom in on .* back design on / }).click();
  const zoom = page.getByRole("dialog").filter({ has: page.getByTestId("zoom-frame") });
  await expect(zoom.getByRole("img", { name: / back design on / })).toBeVisible();
  await zoom.getByRole("button", { name: "Front design", exact: true }).click(); await expect(zoom.getByRole("img", { name: / front design on / })).toBeVisible();
  await zoom.getByRole("button", { name: "Zoom in", exact: true }).click(); await expect(zoom.getByTestId("zoom-frame")).toHaveAttribute("data-scale", "1.50");
  await zoom.getByRole("button", { name: "Close dialog" }).click();
  await expect(card.getByRole("button", { name: "Front design", exact: true })).toHaveAttribute("aria-pressed", "true");
 });
});
function hexToRgb(hex: string) { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; }
