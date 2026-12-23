import { expect, expectNoSidewaysScroll, openStills, pages, scrollThrough, test } from "./site";

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 390, height: 844 },
  { width: 320, height: 740 },
]) {
  test(`DVIndex is shown and linked at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openStills(page, "/");
    await scrollThrough(page);
    const product = page.getByRole("region", { name: "DVIndex", exact: true });
    await expect(product.getByRole("heading", { level: 2 })).toHaveText("All your databases. One IDE.");
    await expect(product.locator(".words strong")).toHaveText("DVIndex");

    const picture = product.getByRole("img", { name: /high-value customers are at churn risk/ });
    await expect(picture).toHaveAttribute("src", "/work/dvindex-answer.webp");
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toBeInViewport();
    await expect(product.getByText(/demo data/), "the picture is labelled as demo data").toBeVisible();

    const ranking = product.getByRole("link", { name: /DataAgentBench/ });
    await expect(ranking).toContainText("Ranked 5th of 44 on DataAgentBench, 2 October 2026");
    // the table changes; this is how it stood that day
    await expect(ranking).toHaveAttribute("href", /^https:\/\/github\.com\/ucbepic\/DataAgentBench\/blob\/[0-9a-f]{40}\//);
    await expect(ranking).toHaveAttribute("href", "https://github.com/ucbepic/DataAgentBench/blob/6ad9d689393ff13b51a6bdcc0b98d1d4d8209f36/README.md#-leaderboard");

    // how it is made is not public
    await expect(product).not.toContainText(/architecture|framework|Jev|GPT|source code/i);
    await expect(product.getByRole("link", { name: /GitHub/ })).toHaveCount(0);
    await expectNoSidewaysScroll(page);
  });
}

test("the DVIndex link opens its site in a new tab", async ({ page, context }) => {
  // beside the words on the home page. In the case study it is there at the start and again at the end
  for (const [path, times] of [["/work/dvindex/", 2], ["/", 1]] as const) {
    await openStills(page, path);
    const links = page.getByRole("link", { name: /Visit DVIndex/ });
    await expect(links).toHaveCount(times);
    for (const link of await links.all()) {
      await expect(link).toHaveAttribute("href", "https://dvindex.co.in");
      await expect(link).toHaveAttribute("rel", "noreferrer");
      await expect(link, "says so to people who cannot see it").toHaveAccessibleName(/opens in a new tab/);
    }
  }
  const [tab] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: /Visit DVIndex/ }).first().click()]);
  await expect(tab).toHaveURL("https://dvindex.co.in/");
  await expect(page, "this page stays").toHaveURL("/");
});

test("the DVIndex result says where it comes from, when, and what it ran on", async ({ page }) => {
  await openStills(page, "/work/dvindex/");
  const results = page.locator("#results");
  await expect(results).toContainText("5th of 44 on DataAgentBench");
  await expect(results).toContainText("2 October 2026");
  await expect(results).toContainText("the hints that come with the test and prompts that I tuned");
  await expect(results).toContainText("I reran seven questions after fixes");
  await expect(results.getByRole("link", { name: /See the ranking/ })).toHaveAttribute("href", /^https:\/\/github\.com\/ucbepic\/DataAgentBench\/blob\/[0-9a-f]{40}\//);
  await expect(results.getByRole("link", { name: /See the evidence/ })).toHaveAttribute("href", "https://github.com/Legend398/dvindex-benchmark-evidence");
  await expect(page.locator("#demo"), "the recording is labelled as made-up data").toContainText("The data is made up.");
});

test("the demo is fetched and plays only when somebody asks for it", async ({ page }) => {
  await openStills(page, "/");
  await page.getByRole("link", { name: "Watch the demo" }).click();
  await expect(page).toHaveURL("/work/dvindex/#demo");
  const video = page.locator("#demo video"), play = page.getByRole("button", { name: "Play the demo" }), size = () => video.evaluate((film: HTMLVideoElement) => film.networkState === film.NETWORK_IDLE || film.networkState === film.NETWORK_EMPTY ? film.buffered.length : -1);
  await expect(play).toBeInViewport();
  expect(await size(), "nothing of it is here yet").toBe(0);
  await play.click();
  await expect(play).toHaveCount(0);
  await expect.poll(() => video.evaluate((film: HTMLVideoElement) => film.currentTime), { message: "it plays" }).toBeGreaterThan(0.2);
  await expect(video).toHaveJSProperty("controls", true);
  await expect(video).toBeFocused();
});

test("every link that leaves the site opens beside it", async ({ page }) => {
  for (const path of pages) {
    await openStills(page, path);
    const outside = page.locator('a[href^="http"]');
    expect(await outside.count()).toBeGreaterThan(0);
    for (const link of await outside.all()) {
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", "noreferrer");
      await expect(link).toHaveAttribute("href", /^https:\/\//);
    }
  }
});
