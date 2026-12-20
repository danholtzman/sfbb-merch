import { test, expect, type Page } from "@playwright/test";
import credentials from "../fixtures/credentials.json" with { type: "json" };
const expected = { light: { logo: /\/sfbb-logo\.png$/, ink: "rgb(21, 25, 31)", surface: "rgb(255, 255, 255)" }, dark: { logo: /\/sfbb-logo-dark\.png$/, ink: "rgb(232, 234, 238)", surface: "rgb(18, 20, 23)" } };
const visibleLogo = (page: Page, scope: string) => page.locator(`${scope} .brand img:visible`);
async function signIn(page: Page) {
 await page.getByLabel("Username",{exact:true}).fill("user");await page.getByLabel("Password",{exact:true}).fill(credentials.memberPassword);await page.getByRole("button",{name:/Sign in/}).click();await expect(page).toHaveURL(/\/shop$/);
}
for(const scheme of ["light","dark"] as const) test(`site, logo and favicon follow ${scheme} device appearance`,async({page},info)=>{
 await page.emulateMedia({colorScheme:scheme});await page.goto("/login");
 const loginLogo=visibleLogo(page,".login-card");
 await expect(loginLogo).toHaveCount(1);await expect.poll(()=>loginLogo.evaluate(image=>(image as HTMLImageElement).currentSrc)).toMatch(expected[scheme].logo);
 const favicon=page.locator(`link[rel="icon"][media="(prefers-color-scheme: ${scheme})"]`);
 await expect(favicon).toHaveAttribute("href",`/brand/favicon-${scheme}.png`);
 await signIn(page);
 await expect(page.locator(".site-header")).toHaveCSS("color",expected[scheme].ink);
 await expect(page.locator("body")).toHaveCSS("background-color",expected[scheme].surface);
 const logo=visibleLogo(page,".site-header");await expect(logo).toHaveCount(1);
 await expect.poll(()=>logo.evaluate(image=>(image as HTMLImageElement).currentSrc)).toMatch(expected[scheme].logo);
 await expect.poll(()=>logo.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
 await page.screenshot({path:info.outputPath(`branding-${scheme}.png`),fullPage:true});
});
test("theme toggle overrides the device appearance and is remembered",async({page})=>{
 await page.emulateMedia({colorScheme:"dark"});await page.goto("/login");
 await expect(page.locator("body")).toHaveCSS("background-color",expected.dark.surface);
 await page.getByRole("button",{name:"Switch to light mode"}).click();
 await expect(page.locator("body")).toHaveCSS("background-color",expected.light.surface);
 await signIn(page);
 await expect(page.locator("body")).toHaveCSS("background-color",expected.light.surface);
 await expect(page.locator("html")).toHaveAttribute("data-theme","light");
 await page.reload();await expect(page.locator("body")).toHaveCSS("background-color",expected.light.surface);
 // Choosing the device's own appearance again clears the saved choice.
 await page.locator(".site-header").getByRole("button",{name:"Switch to dark mode"}).click();
 await expect(page.locator("body")).toHaveCSS("background-color",expected.dark.surface);
 await expect(page.locator("html")).not.toHaveAttribute("data-theme",/./);
 expect(await page.evaluate(()=>localStorage.getItem("sfbb:theme"))).toBeNull();
 await page.emulateMedia({colorScheme:"light"});
 await expect(page.locator("body")).toHaveCSS("background-color",expected.light.surface);
 await expect(page.locator(".site-header").getByRole("button",{name:"Switch to dark mode"})).toBeVisible();
});
