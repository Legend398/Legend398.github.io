import type { Page } from "@playwright/test";
import { about, contact, projects } from "../lib/portfolio";
import { casePages, expect, expectShown, filmIs, stopsOf, tabThrough, test } from "./site";

/*
 * The film itself. These tests draw it in software, where a frame takes a third of a second. So they are few, their
 * picture is small, and they are patient.
 */
test.describe.configure({ timeout: 300_000 });
const patient = { timeout: 60_000 };

const live = (page: Page) => expect(page.locator("html"), "the first frame is drawn").toHaveAttribute("data-picture", "live", { timeout: 150_000 });
/** Which part of the page the film is in. */
const partIs = (page: Page, name: string) => expect(page.locator("html")).toHaveAttribute("data-part", name, patient);

const jump = (page: Page, id: string) => page.evaluate((place) => { location.hash = place; }, id);

/** With a mouse there is a slider for it. On a phone a finger pulls it along, anywhere on the picture. */
async function moonTo(page: Page, side: "left" | "right") {
  const slider = page.getByRole("slider", { name: "Move the moon" });
  if (await slider.isVisible()) return slider.press(side === "right" ? "End" : "Home");
  const { width, height } = page.viewportSize()!, touch = await page.context().newCDPSession(page), y = height / 2;
  const at = (part: number) => [{ x: Math.round(width * part), y }], [from, to] = side === "right" ? [0.2, 0.8] : [0.8, 0.2];
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
  for (let i = 1; i <= 6; i++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + ((to - from) * i) / 6) });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** The picture once it has stopped changing. The film has to be paused. */
async function still(page: Page) {
  let last = await page.screenshot(patient);
  await expect.poll(async () => {
    const now = await page.screenshot(patient), same = now.equals(last);
    last = now;
    return same;
  }, { message: "a paused picture keeps still", ...patient }).toBe(true);
  return last;
}

for (const [device, options] of [
  ["a desktop", { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 0.25 }],
  ["a phone", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 0.5, isMobile: true, hasTouch: true }],
] as const) {
  test.describe(`on ${device}`, () => {
    test.use(options);

    test("the film plays, follows the page and can be paused", async ({ page }) => {
      await page.goto("/?film=on");
      await live(page);
      await expect(page.locator("canvas")).toHaveCount(1);
      await expect(page.locator(".still").first(), "the stills make way").toBeHidden();
      await expectShown(page.getByRole("heading", { level: 1 }), patient.timeout);

      // on through the page
      await jump(page, "about");
      await partIs(page, "about");
      await expectShown(page.getByRole("heading", { name: about.heading }), patient.timeout);
      await jump(page, "contact");
      await partIs(page, "contact");
      await expectShown(page.getByRole("heading", { name: contact.heading }), patient.timeout);
      await expect(page.locator("html"), "it ends in daylight").toHaveAttribute("data-ground", "day", patient);

      // paused in the middle of a scene it stays as it is, and the page goes on from there
      const [, , , story] = await stopsOf(page), pause = page.getByRole("button", { name: "Pause the picture" });
      await page.evaluate((y) => window.scrollTo(0, y), story);
      await expectShown(page.getByText(projects[0].captions![0].text), patient.timeout);
      await pause.click();
      await still(page);
      await expectShown(page.getByText(projects[0].captions![0].text), patient.timeout);
      expect(await page.evaluate(() => scrollY), "the page is where the film is").toBeGreaterThan(story);
      await pause.click();
      await expect.poll(() => page.evaluate(() => Math.round(scrollY)), { message: "it plays on at its own stop", ...patient }).toBe(story);

      // paused, nothing moves by itself. The page and the moon still move the picture
      await pause.click();
      await page.evaluate(() => window.scrollTo(0, 0));
      await expectShown(page.getByRole("heading", { level: 1 }), patient.timeout);
      const start = await still(page);
      await moonTo(page, "right");
      const lit = await still(page);
      expect(lit.equals(start), "the moon moves").toBe(false);
      await page.evaluate(() => window.scrollBy(0, innerHeight / 3));
      expect((await still(page)).equals(lit), "the page moves the film").toBe(false);
      await filmIs(page, "on");
    });

    test("whoever goes through it with Tab always sees where they are", async ({ page }) => {
      // a paused film draws a new picture only where the page moves
      await page.addInitScript(() => sessionStorage.setItem("film-paused", "yes"));
      for (const path of ["/", casePages[1]]) {
        await page.goto(`${path}?film=on`);
        await live(page);
        const { stops, order, hidden } = await tabThrough(page, 15_000);
        expect.soft(order, `${path}: every stop once, in the order of the page`).toEqual(Array.from({ length: stops }, (_, i) => i));
        expect.soft(hidden, `${path}: stops nobody can see`).toEqual([]);
      }
      await filmIs(page, "on");
    });
  });
}

test.describe("all the way through", () => {
  test.use({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 1 });

  test("every number for the graphics card is a number", async ({ page }) => {
    // one that is not draws a black patch with a glow around it, on some machines and not on others
    await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype, wrong = new Set<string>();
      Object.assign(window, { wrong });
      const check = (what: string, values: unknown) => {
        if (values instanceof Float32Array || Array.isArray(values)) {
          if (values.some((value) => typeof value === "number" && !Number.isFinite(value))) wrong.add(`${what} of ${values.length} in ${document.documentElement.dataset.part}`);
        } else if (typeof values === "number" && !Number.isFinite(values)) wrong.add(`${what} in ${document.documentElement.dataset.part}`);
      };
      for (const name of ["bufferData", "bufferSubData", "uniform1f", "uniform2f", "uniform3f", "uniform4f", "uniform1fv", "uniform2fv", "uniform3fv", "uniform4fv", "uniformMatrix3fv", "uniformMatrix4fv"] as const) {
        const send = gl[name] as (...given: unknown[]) => void;
        Object.assign(gl, { [name](this: WebGL2RenderingContext, ...given: unknown[]) {
          given.slice(1).forEach((values) => check(name, values));
          return send.apply(this, given);
        } });
      }
    });
    await page.goto("/?film=on");
    await live(page);
    // from place to place while it plays, and then slowly through every scene
    const stops = await stopsOf(page), long = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-play]:not([data-passing])")].map((act) => Number(act.dataset.play!.split("@").at(-1))));
    for (const y of stops) {
      await page.evaluate((top) => scrollTo(0, top), y);
      await page.waitForTimeout(700);
    }
    await partIs(page, "contact");
    await page.getByRole("button", { name: "Pause the picture" }).click();
    for (const [i, y] of stops.slice(0, -1).entries()) {
      const parts = Math.max(3, Math.ceil(long[i]));
      for (let part = 0; part < parts; part++) {
        await page.evaluate((top) => scrollTo(0, top), y + ((stops[i + 1] - y) * part) / parts);
        await page.waitForTimeout(120);
      }
    }
    expect(await page.evaluate(() => [...(window as unknown as { wrong: Set<string> }).wrong])).toEqual([]);
  });
});

test.describe("on a phone with a sharp screen", () => {
  // large enough for every level of sharpness to have a size of its own
  test.use({ viewport: { width: 412, height: 785 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

  test("the picture is never empty while the film finds its sharpness", async ({ page }) => {
    await page.addInitScript(() => {
      const ask = window.requestAnimationFrame.bind(window), sizes: string[] = [], small = Object.assign(document.createElement("canvas"), { width: 8, height: 8 });
      const pen = small.getContext("2d", { willReadFrequently: true })!;
      Object.assign(window, { sizes });
      // a canvas with a new size is empty, and what is on it when the scripts are done is what the screen shows
      window.requestAnimationFrame = (run) => ask((now) => {
        run(now);
        const film = document.querySelector("canvas"), size = `${film?.width} x ${film?.height}`;
        if (!film || document.documentElement.dataset.picture !== "live" || sizes.at(-1)?.startsWith(size)) return;
        pen.fillStyle = "#000";
        pen.fillRect(0, 0, 8, 8);
        pen.drawImage(film, 0, 0, 8, 8);
        sizes.push(pen.getImageData(0, 0, 8, 8).data.some((value, i) => i % 4 < 3 && value > 20) ? size : `${size} empty`);
      });
    });
    const sizes = () => page.evaluate(() => (window as unknown as { sizes: string[] }).sizes);
    const more = (than: number, message: string) => expect.poll(async () => (await sizes()).length, { message, timeout: 120_000 }).toBeGreaterThan(than);

    // the end of the page is in daylight, where an empty picture cannot be taken for a dark one
    await page.goto("/?film=on#contact");
    await live(page);
    await more(1, "it times a few frames and settles on another level");
    await page.setViewportSize({ width: 785, height: 412 });
    await more(2, "it follows when the phone is turned");
    expect((await sizes()).filter((size) => size.endsWith("empty")), "frames without a picture").toEqual([]);
  });
});

test.describe("from page to page", () => {
  test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 0.25 });

  test("the film runs on into a case study and back", async ({ page }) => {
    await page.goto("/?film=on");
    await live(page);
    // a page that loads again would lose this mark
    await page.locator("canvas").evaluate((canvas) => canvas.setAttribute("data-same", ""));
    const running = async () => {
      await filmIs(page, "on");
      await live(page);
      await expect(page.locator("canvas[data-same]"), "it is still the same picture").toHaveCount(1);
    };

    // where a reader would stop for it. It is there until the scene has been fetched, and again when the scene has played
    const link = page.getByRole("link", { name: "Read the Stocklane case study" }).last();
    await expect(async () => {
      await link.evaluate((at) => window.scrollTo(0, [...at.closest("[data-stage]")!.querySelectorAll("[data-play]")].at(-1)!.getBoundingClientRect().top + scrollY));
      await expectShown(link, 150_000);
      await link.click({ timeout: 2000 });
    }).toPass();
    await expect(page).toHaveURL(/\/work\/stocklane\/$/, patient);
    // the name is on the sign over the gate, so the first words on the page are the ones that come after it
    const name = page.getByRole("heading", { level: 1, name: "Stocklane" });
    await expect(name).toBeInViewport();
    await expectShown(name.locator("xpath=following-sibling::p[1]"), patient.timeout);
    await running();

    await jump(page, "results");
    await expectShown(page.getByRole("heading", { name: "Results", exact: true }), patient.timeout);
    await running();
    // at the very end there is a way on
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expectShown(page.getByRole("navigation", { name: "Next case study" }).getByRole("heading").getByRole("link"), patient.timeout);

    // the jump to the results was a step of its own
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL("/?film=on", patient);
    await expectShown(link, patient.timeout);
    await running();
  });
});
