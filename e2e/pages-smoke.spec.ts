/** Every page renders (no error boundary), at desktop and phone widths, with no horizontal page scroll. */
import { expect, test } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./test-env";

const PAGES = ["/", "/campaigns", "/campaigns/new", "/creators", "/escalations", "/activity", "/reports", "/settings", "/readiness", "/architecture"];

test("all pages render on desktop and mobile", async ({ page }) => {
  await page.goto("/login");
  await page.locator('form[data-hydrated="true"]').waitFor();
  await page.getByLabel("Manager email").fill(E2E_EMAIL);
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));

  // follow into a campaign and an invitation if any exist
  await page.goto("/campaigns");
  const firstCampaign = await page.locator('a[href^="/campaigns/"]:not([href="/campaigns/new"])').first().getAttribute("href").catch(() => null);
  const extra: string[] = [];
  if (firstCampaign) {
    extra.push(firstCampaign);
    await page.goto(firstCampaign);
    const inv = await page.locator('a[href^="/invitations/"]').first().getAttribute("href").catch(() => null);
    if (inv) extra.push(inv);
  }

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width > 500 ? 900 : 844 });
    for (const path of [...PAGES, ...extra]) {
      await page.goto(path);
      await expect(page.getByText("This view could not load")).toHaveCount(0);
      await expect(page.locator("h1").first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      const offenders = overflow > 1
        ? await page.evaluate(() => [...document.querySelectorAll("body *")]
            .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && !el.closest(".overflow-x-auto"))
            .slice(0, 6).map((el) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).slice(0, 60)}`))
        : [];
      expect(overflow, `horizontal overflow on ${path} at ${width}px: ${offenders.join(" | ")}`).toBeLessThanOrEqual(1);
      const name = path === "/" ? "overview" : path.replace(/^\//, "").replace(/[\/]/g, "_").slice(0, 40);
      await page.screenshot({ path: `test-results/tour/${width}-${name}.png`, fullPage: width > 500 });
    }
  }
});
