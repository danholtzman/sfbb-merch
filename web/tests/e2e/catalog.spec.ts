import { expect, test } from "@playwright/test";
import sharp from "sharp";
import credentials from "../fixtures/credentials.json" with { type: "json" };
test.beforeEach(async ({ page, isMobile }) => {
 test.skip(isMobile, "Catalog administration is desktop only.");
 await page.goto("/login");
 await page.getByLabel("Username", { exact: true }).fill("admin");
 await page.getByLabel("Password", { exact: true }).fill(credentials.adminPassword);
 await page.getByRole("button", { name: /Sign in/ }).click();
 await expect(page).toHaveURL(/\/admin$/);
 await page.getByRole("tab", { name: "Merchandise", exact: true }).click();
});
/** Merchandise with artwork offers the season's designs, so the selected season needs one. */
async function seasonDesign(page: import("@playwright/test").Page, name: string) {
 const session = (await (await page.request.get("/api/auth/session")).json()).data;
 const seasonId = await page.getByRole("combobox", { name: "Switch season" }).inputValue();
 const created = await page.request.post(`/api/admin/seasons/${seasonId}/designs/new`, { headers: { Origin: "http://127.0.0.1:3100", "X-CSRF-Token": session.csrfToken }, data: { name, frontArtworkId: null, backArtworkId: null } });
 expect(created.status()).toBe(200);
}
test("adds T-shirt merchandise type-first with product photos per color; Manage merchandise saves every field as it is left", async ({ page }, info) => {
 await seasonDesign(page, "Catalog design");
 await page.getByRole("button", { name: "+ Add merchandise", exact: true }).click();
 const dialog = page.getByRole("dialog");
 await expect(dialog.getByRole("heading", { name: "Add merchandise", exact: true })).toBeVisible();
 await dialog.getByRole("radio", { name: /^T-shirt/ }).check();
 await dialog.getByRole("button", { name: "Continue", exact: true }).click();
 await expect(dialog.getByRole("heading", { name: "Add T-shirt", exact: true })).toBeVisible();
 await expect(dialog.getByLabel("Placeholder shape")).toHaveCount(0);
 await dialog.getByLabel("Merchandise name", { exact: true }).fill("Youth browser tee");
 await dialog.getByLabel("Description", { exact: true }).fill("Lightweight cotton");
 await dialog.getByLabel("Manufacturer URL (optional)", { exact: true }).fill("https://example.com/youth-tee");
 await dialog.getByLabel("Default price", { exact: true }).fill("0");
 // Sizes and their own prices are set while adding.
 for (const size of ["M", "L", "XL", "2XL", "3XL"]) await dialog.getByRole("button", { name: `Remove size ${size}`, exact: true }).click();
 await dialog.getByLabel("Size name 1", { exact: true }).fill("Youth S"); await dialog.getByLabel("Size name 2", { exact: true }).fill("4XL");
 await expect(dialog.getByLabel("Price for 4XL", { exact: true })).toHaveAttribute("placeholder", "0.00 default");
 await dialog.getByLabel("Price for 4XL", { exact: true }).fill("3");
 // Dragging a size's handle reorders the sizes before the item is added.
 const sizeNames = () => dialog.locator(".size-editor-row > input").evaluateAll(inputs => inputs.map(i => (i as HTMLInputElement).value));
 const dragSize = async (name: string, onto: number) => {
  const from = (await dialog.getByRole("button", { name: `Reorder size ${name}`, exact: true }).boundingBox())!, to = (await dialog.locator(".size-editor-row").nth(onto).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2); await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + 4, { steps: 8 }); await page.mouse.up();
 };
 await dragSize("4XL", 0);
 await expect.poll(sizeNames).toEqual(["4XL", "Youth S"]);
 await dialog.getByRole("button", { name: "Reorder size 4XL", exact: true }).focus(); await page.keyboard.press("ArrowDown");
 await expect.poll(sizeNames).toEqual(["Youth S", "4XL"]);
 // Text in inputs is regular weight.
 expect(await dialog.getByLabel("Merchandise name", { exact: true }).evaluate(input => getComputedStyle(input).fontWeight)).toBe("400");
 const photo=await sharp({create:{width:40,height:60,channels:4,background:"blue"}}).png().toBuffer();
 await expect(dialog.getByRole("heading",{name:"Designs",exact:true})).toBeVisible();
 await expect(dialog.getByText("Needed to publish", { exact: true })).toBeVisible();
 await dialog.getByLabel("Upload Band blue front photo",{exact:true}).setInputFiles({name:"front.png",mimeType:"image/png",buffer:photo});
 await dialog.getByLabel("Upload Band blue back photo",{exact:true}).setInputFiles({name:"back.png",mimeType:"image/png",buffer:photo});
 await expect(dialog.getByRole("img", { name: "Band blue front product photo" })).toBeVisible();
 await dialog.getByRole("button", { name: "Add merchandise", exact: true }).click();
 await expect(dialog).toHaveCount(0);
 const section=page.getByRole("article").filter({has:page.getByRole("heading",{name:"Youth browser tee",exact:true})});
 await expect(section.locator('svg image[data-blank="true"]')).toHaveCount(2);
 await section.getByRole("button",{name:"Manage merchandise",exact:true}).click();
 await expect(dialog.getByRole("heading", { name: "Manage Youth browser tee" })).toBeVisible();
 await expect(dialog.getByRole("button", { name: "Save details" })).toHaveCount(0);
 await expect(dialog.getByRole("button", { name: "Save colors" })).toHaveCount(0);
 await expect(dialog.getByLabel("Manufacturer URL (optional)", { exact: true })).toHaveValue("https://example.com/youth-tee");
 await dialog.getByLabel("Manufacturer URL (optional)", { exact: true }).fill("https://example.com/updated-tee");
 await dialog.getByLabel("Default price", { exact: true }).fill("27.50");
 await expect(dialog.getByRole("status")).toHaveText("All changes saved");
 await dialog.getByLabel("Description", { exact: true }).click();
 await expect(dialog.getByRole("status")).toHaveText("All changes saved");
 await expect(dialog.getByLabel("Price for 4XL", { exact: true })).toHaveValue("3.00");
 // Sizes can be added, renamed, given their own price and removed.
 await dialog.getByRole("button", { name: "+ Add size", exact: true }).click();
 await expect(dialog.getByLabel("Size name 3", { exact: true })).toHaveValue("Size 3");
 await dialog.getByLabel("Size name 3", { exact: true }).fill("5XL"); await dialog.getByLabel("Size name 3", { exact: true }).press("Enter");
 await expect(dialog.getByRole("status")).toHaveText("All changes saved");
 // Dragging a size saves the new order at once.
 await dragSize("5XL", 0);
 await expect.poll(sizeNames).toEqual(["5XL", "Youth S", "4XL"]);
 await expect(dialog.getByRole("status")).toHaveText("All changes saved");
 await dialog.getByLabel("Price for 5XL", { exact: true }).fill("31"); await dialog.getByLabel("Price for 5XL", { exact: true }).press("Enter");
 await expect(dialog.getByRole("button", { name: "Use default" })).toHaveCount(2);
 await expect(dialog.getByRole("status")).toHaveText("All changes saved");
 await expect.poll(sizeNames).toEqual(["5XL", "Youth S", "4XL"]);
 await dialog.getByRole("button", { name: "Remove size 5XL", exact: true }).click();
 await expect(dialog.getByLabel("Size name 3", { exact: true })).toHaveCount(0);
 await expect(dialog.getByRole("status")).toHaveText("All changes saved");
 // Designs are the season's designs: the item checks them, and new ones are added under Merchandise › Designs.
 await expect(dialog.getByRole("checkbox", { name: /Catalog design/ })).toBeChecked();
 await expect(dialog.getByRole("button", { name: "Uncheck all", exact: true })).toBeDisabled();
 await expect(dialog.getByRole("button", { name: /Design just for this item|New design/ })).toHaveCount(0);
 // A new color saves at once and asks for its own photos.
 await dialog.getByRole("button", { name: "+ Add color" }).click();
 await expect(dialog.getByLabel("Color name 2", { exact: true })).toHaveValue("Color 2");
 await dialog.getByLabel("Color name 2", { exact: true }).fill("Cream");
 await dialog.getByLabel("Swatch 2", { exact: true }).fill("#fff0cc");
 await dialog.getByLabel("Color name 2", { exact: true }).press("Enter");
 await expect(dialog.getByText("Needed to publish", { exact: true })).toBeVisible();
 await dialog.getByLabel("Upload Cream front photo", { exact: true }).setInputFiles({ name: "cream.png", mimeType: "image/png", buffer: photo });
 await expect(dialog.getByRole("img", { name: "Cream front product photo" })).toBeVisible();
 await page.screenshot({ path: info.outputPath("manage-merchandise.png"), fullPage: true });
 await dialog.getByRole("button", { name: "Done", exact: true }).click();
 await expect(section).toContainText("$27.50");
 await expect(section.getByRole("link", { name: "View manufacturer details" })).toHaveAttribute("href", "https://example.com/updated-tee");
 await expect(section).toContainText("Youth S · 4XL");
 await expect(section).toContainText("Cream");
 await expect(section.getByLabel("Preview color")).toHaveValue(/.+/);
 // Leaving a field by pressing Done still saves it.
 await section.getByRole("button", { name: "Manage merchandise", exact: true }).click();
 await dialog.getByLabel("Color name 2", { exact: true }).fill("Ivory");
 await dialog.getByRole("button", { name: "Done", exact: true }).click();
 await expect(dialog).toHaveCount(0);
 await expect(section).toContainText("Ivory");
 // The name can be changed; a blank name goes back to the saved one.
 await section.getByRole("button", { name: "Manage merchandise", exact: true }).click();
 const name = dialog.getByLabel("Name", { exact: true });
 await expect(name).toHaveValue("Youth browser tee");
 await name.fill(""); await name.press("Tab");
 await expect(name).toHaveValue("Youth browser tee");
 await name.fill("Youth crew tee"); await name.press("Enter");
 await expect(dialog.getByRole("status")).toHaveText("All changes saved");
 await expect(dialog.getByRole("heading", { name: "Manage Youth crew tee" })).toBeVisible();
 await dialog.getByRole("button", { name: "Done", exact: true }).click();
 await expect(page.getByRole("heading", { name: "Youth crew tee", exact: true })).toBeVisible();
 const renamed = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Youth crew tee", exact: true }) });
 await renamed.getByRole("button", { name: "Manage merchandise", exact: true }).click();
 await name.fill("Youth browser tee"); await dialog.getByRole("button", { name: "Done", exact: true }).click();
 await expect(dialog).toHaveCount(0);
 await expect(section).toBeVisible();
 await section.getByRole("button", { name: "Manage merchandise", exact: true }).click();
 await dialog.getByRole("button", { name: "Remove Ivory back photo" }).count().then(n => expect(n).toBe(0));
 await dialog.getByRole("button", { name: "Remove Band blue back photo", exact: true }).click();
 await expect(dialog.getByLabel("Upload Band blue back photo", { exact: true })).toBeAttached();
 await dialog.getByRole("button", { name: "Remove color 1", exact: true }).click();
 await dialog.getByRole("button", { name: "Yes, remove color", exact: true }).click();
 await expect(dialog.getByRole("button", { name: "Remove color 1", exact: true })).toBeDisabled();
 await expect(dialog.getByLabel("Color name 1", { exact: true })).toHaveValue("Ivory");
 await dialog.getByRole("button", { name: "Delete merchandise", exact: true }).click();
 await expect(dialog.getByRole("heading")).toHaveText("Delete Youth browser tee?");
 await dialog.getByRole("button", { name: "Keep merchandise" }).click();
 await dialog.getByRole("button", { name: "Delete merchandise", exact: true }).click();
 await dialog.getByRole("button", { name: "Yes, delete merchandise", exact: true }).click();
 await expect(dialog).toHaveCount(0);
 await expect(section).toHaveCount(0);
});
test("going back to the type step clears the form, and duplicate color errors stay in the modal", async ({ page }) => {
 await seasonDesign(page, "Catalog design");
 await page.getByRole("button", { name: "+ Add merchandise", exact: true }).click();
 const dialog = page.getByRole("dialog");
 await dialog.getByRole("button", { name: "Continue", exact: true }).click();
 await dialog.getByLabel("Merchandise name", { exact: true }).fill("Draft");
 await dialog.getByRole("button", { name: "Back", exact: true }).click();
 await dialog.getByRole("button", { name: "Continue", exact: true }).click();
 await expect(dialog.getByLabel("Merchandise name", { exact: true })).toHaveValue("");
 await dialog.getByLabel("Merchandise name", { exact: true }).fill("Duplicate colors");
 await dialog.getByRole("button", { name: "+ Add color" }).click();
 await dialog.getByLabel("Color name 2", { exact: true }).fill(" band blue ");
 await dialog.getByRole("button", { name: "Add merchandise", exact: true }).click();
 await expect(dialog.getByRole("alert")).toContainText("Color names must be unique");
 await dialog.getByRole("button", { name: "Change type", exact: true }).click();
 await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
 await expect(dialog).toHaveCount(0);
});

test("catalog routes enforce CSRF, versions, and administrator identity", async ({ page }) => {
 const session = (await (await page.request.get("/api/auth/session")).json()).data;
 const seasons = (await (await page.request.get("/api/admin/seasons")).json()).data;
 const catalogUrl = `/api/admin/seasons/${seasons[0].id}/catalog`;
 const catalog = (await (await page.request.get(catalogUrl)).json()).data;
 const style = catalog.styles[0];
 const url = `/api/admin/styles/${style.id}/price`;
 expect((await page.request.patch(url, { headers: { Origin: "http://127.0.0.1:3100" }, data: { expectedVersion: style.version, unitPriceCents: 1 } })).status()).toBe(403);
 const headers = { Origin: "http://127.0.0.1:3100", "X-CSRF-Token": session.csrfToken };
 expect((await page.request.patch(url, { headers, data: { expectedVersion: style.version, unitPriceCents: 1.5 } })).status()).toBe(422);
 expect((await page.request.patch(url, { headers, data: { expectedVersion: style.version + 1, unitPriceCents: 1 } })).status()).toBe(409);
 await page.getByRole("button", { name: "Sign out" }).click();
 await expect(page).toHaveURL(/\/login$/);
 expect((await page.request.get(catalogUrl)).status()).toBe(401);
 await page.getByLabel("Username", { exact: true }).fill("user");
 await page.getByLabel("Password", { exact: true }).fill(credentials.memberPassword);
 await page.getByRole("button", { name: /Sign in/ }).click();
 await expect(page).toHaveURL(/\/shop$/);
 expect((await page.request.get(catalogUrl, { headers: { "X-Role": "admin" } })).status()).toBe(403);
});
