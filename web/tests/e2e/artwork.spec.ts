import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";
import credentials from "../fixtures/credentials.json" with { type: "json" };
/** Holds image uploads to a URL until released, so their loading state can be checked. */
async function holdUploads(page: Page, url: string) {
 let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
 await page.route(url, async route => { if (route.request().method() === "POST") await gate; await route.continue(); });
 return release;
}
test("gallery uploads are chosen for designs, blanks persist through reload, and gallery artwork can be deleted", async ({ page, isMobile }, info) => {
 test.skip(isMobile, "Artwork administration is desktop only.");
 await page.goto("/login");
 await page.getByLabel("Username", { exact: true }).fill("admin");
 await page.getByLabel("Password", { exact: true }).fill(credentials.adminPassword);
 await page.getByRole("button", { name: /Sign in/ }).click();
 await expect(page).toHaveURL(/\/admin$/);
 const session = (await (await page.request.get("/api/auth/session")).json()).data;
 const headers = { Origin: "http://127.0.0.1:3100", "X-CSRF-Token": session.csrfToken };
 const firstSeason = (await (await page.request.get("/api/admin/seasons")).json()).data[0];
 const created = await page.request.post("/api/admin/seasons", { headers, data: { name: "Artwork browser season", opensOn: "2027-04-01", closesOn: "2027-04-30", announcement: "", copyFromSeasonId: firstSeason.id, reuseArtwork: true } });
 expect(created.ok()).toBe(true);
 const copy = (await created.json()).data;
 await page.reload();
 await page.getByLabel("Switch season").selectOption(copy.id);
 await page.getByRole("tab", { name: "Merchandise", exact: true }).click();
 const png = await sharp({ create: { width: 30, height: 50, channels: 4, background: { r: 200, g: 10, b: 80, alpha: .5 } } }).png().toBuffer();
 // The gallery is shared by every season.
 await page.getByRole("tab", { name: "Artwork", exact: true }).click();
 const releaseGallery = await holdUploads(page, "**/api/admin/artwork");
 await page.getByLabel("Upload artwork", { exact: true }).setInputFiles([{ name: "Gallery_front.png", mimeType: "image/png", buffer: png }]);
 // While the upload runs, the button shows a spinner and the gallery a placeholder card.
 await expect(page.locator(".gallery-upload")).toContainText("Uploading…");
 await expect(page.getByLabel("Upload artwork", { exact: true })).toBeDisabled();
 await expect(page.locator(".gallery-card.is-placeholder [data-testid=upload-spinner]")).toBeVisible();
 releaseGallery();
 await expect(page.getByText("1 artwork image added", { exact: true })).toBeVisible();
 const card = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Gallery front", exact: true }) });
 await expect.poll(() => card.getByRole("img").evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(30);
 await expect(card).toContainText("Not used yet");
 await card.getByRole("button", { name: "Rename", exact: true }).click();
 await page.getByLabel("Artwork name", { exact: true }).fill("Browser front");
 await page.getByRole("button", { name: "Save", exact: true }).click();
 await expect(page.getByRole("heading", { name: "Browser front", exact: true })).toBeVisible();
 await page.screenshot({ path: info.outputPath("artwork-gallery.png"), fullPage: true });
 // Pick that artwork for the front and upload new back artwork while editing the season design.
 await page.getByRole("tab", { name: "Merchandise", exact: true }).click();
 await page.getByLabel("Switch season").selectOption(copy.id);
 await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Designs", exact: true }).click();
 await page.getByRole("button", { name: "Edit Season artwork", exact: true }).click();
 const edit = page.getByRole("dialog", { name: "Edit Season artwork" });
 // Choosing artwork opens its own dialog with search, filters and paging.
 await edit.getByRole("button", { name: "Choose front artwork", exact: true }).click();
 const chooser = page.getByRole("dialog", { name: "Choose front artwork" });
 await expect(chooser).toContainText("Season artwork");
 await chooser.getByRole("searchbox").fill("nothing like this");
 await expect(chooser).toContainText("No artwork matches.");
 await chooser.getByRole("searchbox").fill("browser");
 await chooser.getByRole("button", { name: /^Browser front/ }).click();
 await page.screenshot({ path: info.outputPath("artwork-chooser.png"), fullPage: true });
 await chooser.getByRole("button", { name: "Use artwork", exact: true }).click();
 await expect(chooser).toHaveCount(0);
 await expect(edit.getByRole("img", { name: "Front artwork: Browser front" })).toBeVisible();
 // Upload new back artwork from the chooser; it joins the gallery and is selected.
 await edit.getByRole("button", { name: "Choose back artwork", exact: true }).click();
 const backChooser = page.getByRole("dialog", { name: "Choose back artwork" });
 const releaseChooser = await holdUploads(page, "**/api/admin/artwork");
 await backChooser.locator('input[type="file"]').setInputFiles({ name: "back.png", mimeType: "image/png", buffer: png });
 await expect(backChooser.locator(".chooser-upload.is-uploading [data-testid=upload-spinner]")).toBeVisible();
 await expect(backChooser.getByRole("button", { name: "Use artwork", exact: true })).toBeDisabled();
 releaseChooser();
 await expect(backChooser).toContainText("Selected: back");
 await backChooser.getByRole("button", { name: "Use artwork", exact: true }).click();
 await expect(edit.getByRole("img", { name: "Back artwork: back" })).toBeVisible();
 await expect.poll(() => edit.getByRole("img", { name: "Back artwork: back" }).evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(30);
 await page.screenshot({ path: info.outputPath("design-artwork.png"), fullPage: true });
 await edit.getByRole("button", { name: "Save design", exact: true }).click();
 await expect(edit).toHaveCount(0);
 await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Items", exact: true }).click();
 const first = page.getByRole("article").first();
 const dialog = page.getByRole("dialog", { name: "Manage Browser test tee" });
 await expect(first.locator('svg image[data-artwork="true"]')).toHaveCount(1);
 await expect(first.locator('[data-no-photo="true"]')).toHaveCount(1);
 await expect(first.getByRole("button",{name:"Edit back preview for Browser test tee",exact:true})).toHaveCount(0);
 await first.getByRole("button", { name: "Manage merchandise", exact: true }).click();
 const releasePhoto = await holdUploads(page, "**/api/admin/styles/*/blank-photos/front");
 await dialog.getByLabel("Upload Blue front photo", { exact: true }).setInputFiles({ name: "blank.png", mimeType: "image/png", buffer: png });
 // The empty photo slot shows a spinner until the upload finishes.
 await expect(dialog.locator(".photo-empty.is-uploading [data-testid=upload-spinner]")).toBeVisible();
 await expect(dialog.locator(".photo-empty.is-uploading")).toContainText("Uploading…");
 releasePhoto();
 await expect(dialog.getByRole("img", { name: "Blue front product photo" })).toBeVisible();
 await expect(dialog.locator("[data-testid=upload-spinner]")).toHaveCount(0);
 await dialog.getByLabel("Upload Blue back photo", { exact: true }).setInputFiles({name:"back-shirt.png",mimeType:"image/png",buffer:png});
 await expect(dialog.getByRole("img", { name: "Blue back product photo" })).toBeVisible();
 await dialog.getByRole("button", { name: "Done", exact: true }).click();
 await page.reload();
 await page.getByLabel("Switch season").selectOption(copy.id);
 await page.getByRole("tab", { name: "Merchandise", exact: true }).click();
 await expect(first.locator('svg image[data-blank="true"]')).toHaveCount(2);
 await expect(first.getByRole("button",{name:"Edit back preview for Browser test tee",exact:true})).toBeVisible();
 // Deleting gallery artwork names where it is used and clears it from that design.
 await page.getByRole("tab", { name: "Artwork", exact: true }).click();
 await page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Browser front", exact: true }) }).getByRole("button", { name: "Delete", exact: true }).click();
 const confirm = page.getByRole("dialog");
 await expect(confirm.getByRole("heading")).toHaveText("Delete Browser front?");
 await expect(confirm).toContainText("Artwork browser season · Browser test tee · Season artwork (front)");
 await confirm.getByRole("button", { name: "Yes, delete artwork", exact: true }).click();
 await expect(page.getByRole("heading", { name: "Browser front", exact: true })).toHaveCount(0);
 await page.getByRole("tab", { name: "Merchandise", exact: true }).click();
 await page.getByLabel("Switch season").selectOption(copy.id);
 await expect(first.getByText("No front artwork chosen", { exact: true })).toBeVisible();
 const current = (await (await page.request.get("/api/admin/seasons")).json()).data.find((s: { id: string }) => s.id === copy.id);
 expect((await page.request.delete(`/api/admin/seasons/${copy.id}`, { headers, data: { expectedVersion: current.version } })).ok()).toBe(true);
});
