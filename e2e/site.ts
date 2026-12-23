import { test as base, expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { projects } from "../lib/portfolio";

// ---- what there is -------------------------------------------------------------------------------------------------

export const casePages = projects.map((project) => `/work/${project.slug}/`);
export const pages = ["/", ...casePages];
/** An address the site does not have. What is wrong there is found by its own test, so no other test goes there. */
export const nowhere = "/nobody/was/here/";

export const sizes = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
] as const;

// ---- every test ----------------------------------------------------------------------------------------------------

/** Keeps a browser on this machine: no test counts as a visit in the statistics, and links out lead to an empty page. */
export async function stayHere(context: BrowserContext) {
  await context.route(
    (url) => url.hostname !== "127.0.0.1",
    (route) => (route.request().resourceType() === "document"
      ? route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Elsewhere</title>" })
      : route.fulfill({ contentType: "text/javascript", body: "" })),
  );
}

/** Writes down whatever goes wrong in a browser: errors in the console, errors in scripts, refused and failed requests. */
export function watch(context: BrowserContext) {
  const problems: string[] = [];
  context.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()} (${message.location().url})`);
  });
  context.on("weberror", (error) => problems.push(`script: ${error.error().stack ?? error.error().message}`));
  context.on("response", (response) => {
    if (response.status() >= 400) problems.push(`answer ${response.status()}: ${response.url()}`);
  });
  context.on("requestfailed", (request) => {
    const why = request.failure()?.errorText;
    // leaving a page stops whatever it was still loading, and "csp" is what a script gets where scripts are switched off
    if (why !== "net::ERR_ABORTED" && why !== "csp") problems.push(`request: ${why} ${request.url()}`);
  });
  return problems;
}

/** Drops the problems a test caused on purpose. */
export function forgive(problems: string[], cause: RegExp) {
  for (let i = problems.length - 1; i >= 0; i--) if (cause.test(problems[i])) problems.splice(i, 1);
}

export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ context }, use) => {
      await stayHere(context);
      const problems = watch(context);
      await use(problems);
      expect(problems, "nothing went wrong in the browser").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

// ---- the ways a page can be shown ----------------------------------------------------------------------------------

export const filmIs = (page: Page, mode: "on" | "ask" | "none") => expect(page.locator("html")).toHaveAttribute("data-film", mode);

/** The page as stills. The browser in these tests draws in software, and the film does not play there unless it is asked to. */
export async function openStills(page: Page, path: string) {
  const answer = await page.goto(path);
  await filmIs(page, "none");
  return answer;
}

/** Nobody sees this button until the keyboard gets to it, and then it lies on top of the menu. So go there, press it, and leave it again. */
export const pauseOf = (page: Page) => page.getByRole("button", { name: /^(Pause the picture|Let the picture move)$/ });
export async function pressPause(page: Page) {
  await pauseOf(page).press("Enter");
  await pauseOf(page).blur();
}

/**
 * The film's layout with its controls and without its picture, which is what a visitor sees while it loads.
 * The files of the world are asked for and never answered, so nothing slow is drawn.
 */
export async function openUnlit(page: Page, path: string) {
  await page.route(/\/world\/[^/]+\.(png|webp|bin)$/, () => undefined);
  const answer = await page.goto(`${path}?film=on`);
  await filmIs(page, "on");
  await expect(pauseOf(page)).toBeAttached();
  // everything has been measured and the first words are up
  await expect(page.locator("html")).toHaveAttribute("data-told");
  return answer;
}

/** Makes the page believe there is a graphics card, so that the film plays for somebody who only presses the button. */
export const pretendCard = (page: Page) => page.addInitScript(() => {
  const real = WebGL2RenderingContext.prototype.getParameter;
  WebGL2RenderingContext.prototype.getParameter = function (name) {
    const value = real.call(this, name);
    return typeof value === "string" && /swiftshader|llvmpipe|software/i.test(value) ? "A graphics card" : value;
  };
});

/** A quick swipe upwards, `far` pixels long. The page needs a touch screen for it. */
export async function finger(page: Page) {
  const touch = await page.context().newCDPSession(page), { width, height } = page.viewportSize()!, from = Math.round(height * 0.78);
  return async (far: number) => {
    const begun = Date.now() / 1000, at = (type: "touchStart" | "touchMove" | "touchEnd", y: number, second: number) => touch.send("Input.dispatchTouchEvent", { type, timestamp: begun + second, touchPoints: type === "touchEnd" ? [] : [{ x: width / 2, y }] });
    await at("touchStart", from, 0);
    for (let part = 1; part <= 6; part++) await at("touchMove", from - (far * part) / 6, part * 0.012);
    await at("touchEnd", 0, 0.076);
  };
}

/** Pictures load when they come near the screen, so go past all of them once. */
export async function scrollThrough(page: Page) {
  const { tall, step } = await page.evaluate(() => ({ tall: document.documentElement.scrollHeight, step: innerHeight / 2 }));
  for (let y = 0; y < tall; y += step) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(20);
  }
  await page.waitForFunction(() => [...document.images].every((image) => image.complete || !image.checkVisibility()));
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** Addresses of pictures that should be on the page and did not arrive. Go past them first. */
export const missingPictures = (page: Page) => page.locator("img").evaluateAll((images) => (images as HTMLImageElement[])
  .filter((image) => image.checkVisibility() && !(image.complete && image.naturalWidth > 0))
  .map((image) => image.currentSrc || image.src));

// ---- measuring -----------------------------------------------------------------------------------------------------

export async function expectNoSidewaysScroll(page: Page) {
  const { full, view } = await page.evaluate(() => ({
    full: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    view: document.documentElement.clientWidth,
  }));
  expect.soft(full, `${page.url()} is no wider than the window`).toBeLessThanOrEqual(view);
}

/** What a finger can hardly hit: smaller than 44 px one way or the other. A pin in the picture is as large as the name on it. */
export const smallTargets = (page: Page, inside = "body") => page.locator(inside).evaluate((part) => [...part.querySelectorAll<HTMLElement>("a, button, input, summary, select")]
  .filter((target) => target.checkVisibility() && !target.matches(".skipLink"))
  .map((target) => ({ name: (target.getAttribute("aria-label") ?? target.textContent ?? "").replace(" (opens in a new tab)", "").trim() || target.tagName, box: (target.matches(".filmLabel") ? target.firstElementChild! : target).getBoundingClientRect() }))
  .filter(({ box }) => box.width < 43.5 || box.height < 43.5)
  .map(({ name, box }) => `${name}: ${Math.round(box.width)} by ${Math.round(box.height)}`));

/**
 * Goes through the whole page with Tab. `order` has the stops as they came, `hidden` those that nobody could see.
 * The page may take up to `patience` to bring the place of a stop on screen.
 */
export async function tabThrough(page: Page, patience: number) {
  const stops = await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, summary, [tabindex]")].filter((element) => element.tabIndex >= 0 && element.checkVisibility({ visibilityProperty: true }));
    all.forEach((element, i) => element.setAttribute("data-stop", String(i)));
    return all.length;
  });
  const order: number[] = [], hidden: string[] = [];
  const look = () => page.evaluate(() => {
    const element = document.activeElement as HTMLElement, style = getComputedStyle(element), box = element.getClientRects()[0] ?? element.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2, top = document.elementFromPoint(x, y);
    let on = 1;
    for (let at: Element | null = element; at; at = at.parentElement) on *= Number(getComputedStyle(at).opacity);
    // on the trail the ring is round the stop itself, which is smaller than what can be pressed
    const ring = [style, getComputedStyle(element, "::before")].some((part) => part.outlineStyle !== "none" && parseFloat(part.outlineWidth) >= 2);
    const why = !ring ? "has no ring"
      : box.top < -1 || box.left < -1 || box.bottom > innerHeight + 1 || box.right > innerWidth + 1 ? "is off the screen"
        : on < 0.9 ? "has faded"
          : !top || !(element.contains(top) || top.contains(element)) ? `is covered by ${top?.closest("[class]")?.className || top?.tagName}` : "";
    return { at: Number(element.dataset.stop ?? -1), name: (element.getAttribute("aria-label") ?? element.textContent ?? "").trim() || element.tagName, why };
  });
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press("Tab");
    const until = Date.now() + patience;
    let stop = await look();
    while (stop.why && Date.now() < until) {
      await page.waitForTimeout(50);
      stop = await look();
    }
    order.push(stop.at);
    if (stop.why) hidden.push(`${stop.name} ${stop.why}`);
  }
  return { stops, order, hidden };
}

/** Where the page stops: one place for every act of the film. */
export const stopsOf = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-play]")].filter((act) => act.dataset.passing === undefined).map((act) => Math.round(act.getBoundingClientRect().top + scrollY)));

/** Words fade with their scene. These are fully there. */
export async function expectShown(words: Locator, timeout?: number) {
  await expect.poll(() => words.evaluate((element) => {
    let on = 1;
    for (let at: Element | null = element; at; at = at.parentElement) on *= Number(getComputedStyle(at).opacity);
    return on;
  }), { message: "the words are fully there", timeout }).toBeGreaterThan(0.95);
  await expect(words).toBeInViewport();
}

export type Line = {
  text: string;
  /** The number of its element on the page, the number of the paragraph that is in, and which line of its element this is. */
  piece: number;
  block: number;
  nth: number;
  /** Part of the menu, the route or the controls, which stay where they are while the page scrolls. */
  floats: boolean;
  /** In a panel that is taller than the screen. It fades out before it reaches the menu and the route. */
  fades: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  size: number;
  weight: number;
};

/** Every line of text a sighted visitor has on the page, and where it stands. What is kept for screen readers only is left out. */
export function linesOf(page: Page): Promise<Line[]> {
  return page.evaluate(() => {
    const lines: Line[] = [];
    const known = new Map<Element, boolean>(), pieces = new Map([...document.querySelectorAll("*")].map((element, i) => [element, i])), count = new Map<Element, number>();
    const shows = (element: Element | null): boolean => {
      if (!element) return true;
      let on = known.get(element);
      if (on === undefined) {
        const style = getComputedStyle(element);
        on = style.display !== "none" && style.visibility === "visible" && Number(style.opacity) > 0.9 && !style.clipPath.startsWith("inset(50%") && shows(element.parentElement);
        known.set(element, on);
      }
      return on;
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement, text = node.nodeValue?.replace(/\s+/g, " ") ?? "";
      // whatever is folded away in a closed list still has its boxes
      if (!parent || !text.trim() || parent.closest("script, style, noscript, .skipLink, .film") || !parent.checkVisibility() || !shows(parent)) continue;
      const style = getComputedStyle(parent), range = document.createRange();
      range.selectNodeContents(node);
      for (const box of range.getClientRects()) {
        if (box.width < 1 || box.height < 1) continue;
        const nth = count.get(parent) ?? 0;
        count.set(parent, nth + 1);
        lines.push({
          text, nth, piece: pieces.get(parent)!, block: pieces.get(parent.closest("p, li, h1, h2, h3, dt, dd, summary, figcaption, div") ?? parent)!,
          floats: parent.closest(".siteHeader, .route, .controls, .begin") !== null, fades: parent.closest("[data-over]") !== null,
          x: box.left + scrollX, y: box.top + scrollY, w: box.width, h: box.height,
          color: style.color, size: parseFloat(style.fontSize), weight: Number(style.fontWeight),
        });
      }
    }
    return lines;
  });
}

const squeeze = (text: string) => text.replace(/\s+/g, "");

/** Those of the `sentences` that cannot be read anywhere in these lines. Spaces do not count, because a command that is broken over two lines has none there. */
export function notIn(lines: readonly Line[], sentences: readonly string[]) {
  const blocks = new Map<number, string[]>();
  for (const { block, text } of lines) {
    const parts = blocks.get(block) ?? [];
    // a text that runs over several lines is listed once for each of them
    if (parts.at(-1) !== text) parts.push(text);
    blocks.set(block, parts);
  }
  const all = [...blocks.values()].map((parts) => squeeze(parts.join(""))).join("\n");
  return sentences.filter((sentence) => !all.includes(squeeze(sentence)));
}

/**
 * Reads the film's layout from top to bottom, while words come up and go. The film is paused for it, so the page alone moves it and nothing depends on the clock.
 * `never` has the lines that could not be seen whole at any moment, `clashes` the words that stood on others.
 * `look` is called wherever other words are up than before.
 */
export async function readThrough(page: Page, look?: () => Promise<void>) {
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
  // whoever wants to read everything opens the lists too
  await page.evaluate(() => document.querySelectorAll("details").forEach((list) => { list.open = true; }));
  if (await pauseOf(page).textContent() === "Pause the picture") await pressPause(page);
  const { high, wide } = await page.evaluate(() => ({ high: innerHeight, wide: document.documentElement.clientWidth }));
  const shown: Line[] = [], lines = new Map<string, string>(), whole = new Set<string>(), clashes = new Set<string>();
  let from = 0, up = "", who = "", last = false;
  while (!last) {
    // on to the next place where other words are up, or the same ones stand elsewhere
    const next = await page.evaluate(async ({ from, up }) => {
      const words = [...document.querySelectorAll<HTMLElement>("[data-words]")], tall = document.documentElement.scrollHeight - innerHeight;
      const box = (part: Element) => part.getBoundingClientRect().toJSON() as DOMRect, frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      // a stop where a long story plays has as much to say as many others, so go through it slowly
      const acts = [...document.querySelectorAll<HTMLElement>("[data-play]")].map((act) => ({ top: act.getBoundingClientRect().top + scrollY, long: Number(act.dataset.play!.split("@").at(-1)) }));
      const step = (y: number) => innerHeight / Math.max(12, 2 * (acts.findLast((act) => act.top <= y + 1)?.long ?? 0));
      const there = () => words.filter((part) => part.dataset.on !== undefined), where = () => there().map((part) => `${words.indexOf(part)} at ${Math.round(box(part).top)}`).join();
      for (let y = from; ; y += step(y)) {
        window.scrollTo(0, Math.min(y, tall));
        await frames();
        let now = where();
        if (now === up && y < tall) continue;
        // a busy machine takes a moment longer to put everything in its place
        for (let before = ""; before !== now; now = where()) {
          before = now;
          await frames();
        }
        const on = there();
        // the menu, the route and the controls lie on top of everything
        const menu = [...document.querySelectorAll(".siteHeader a")].map(box), feet = [...document.querySelectorAll("[data-solid]")].filter((part) => part.checkVisibility({ opacityProperty: true })).map(box);
        return { y: y + step(y), up: now, who: on.map((part) => words.indexOf(part)).join(), last: y >= tall, solid: [...menu, ...feet], free: [Math.max(0, ...menu.map((b) => b.bottom)), Math.min(innerHeight, ...feet.map((b) => b.top))] };
      }
    }, { from, up });
    const at = await page.evaluate(() => scrollY), here = (await linesOf(page)).filter((line) => !line.floats && line.y + line.h > at && line.y < at + high);
    for (const line of here) {
      const key = `${line.piece}/${line.nth}`, top = line.y - at, bottom = top + line.h;
      lines.set(key, line.text.trim());
      if (line.x < -1 || line.x + line.w > wide + 1) continue;
      const covered = next.solid.some((box) => line.x < box.right && line.x + line.w > box.left && top + line.h * 0.2 < box.bottom && top + line.h * 0.8 > box.top);
      if (line.fades ? top > next.free[0] - 2 && bottom < next.free[1] + 2 : top > -1 && bottom < high + 1 && !covered) whole.add(key);
    }
    for (const clash of printedOver(here)) clashes.add(clash);
    shown.push(...here);
    if (look && next.who !== who) await look();
    ({ y: from, up, who, last } = next);
  }
  return { shown, never: [...lines].filter(([key]) => !whole.has(key)).map(([, text]) => text), clashes: [...clashes] };
}

/** Words that stand on top of other words. */
export function printedOver(lines: readonly Line[]) {
  const found = new Set<string>(), fixed = lines.filter((line) => !line.floats);
  fixed.forEach((a, i) => {
    for (const b of fixed.slice(i + 1)) {
      const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (a.piece !== b.piece && w > 0 && h > 0 && w * h > 0.25 * Math.min(a.w * a.h, b.w * b.h)) found.add(`"${a.text.trim()}" and "${b.text.trim()}"`);
    }
  });
  return [...found];
}

/**
 * Lines that are too close to what stands behind them, measured on the picture itself: 4.5 to 1, or 3 to 1 for large letters.
 * `desk` is any page that may run scripts; the sums are done there.
 */
export async function hardToRead(page: Page, desk: Page, { fullPage = true } = {}) {
  const lines = await linesOf(page);
  const from = fullPage ? { x: 0, y: 0 } : await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  // the same picture with the letters taken out is what the letters stand on
  const shot = await page.screenshot({
    fullPage,
    scale: "css",
    style: "*, *::before, *::after { color: transparent !important; text-decoration-color: transparent !important; transition: none !important; }",
  });
  return desk.evaluate(async ({ png, lines, from }) => {
    const bytes = Uint8Array.from(atob(png), (letter) => letter.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const paper = new OffscreenCanvas(picture.width, picture.height).getContext("2d", { willReadFrequently: true })!;
    paper.drawImage(picture, 0, 0);
    const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    const luminance = (r: number, g: number, b: number) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    const found: string[] = [];
    for (const line of lines) {
      const x = Math.max(0, Math.floor(line.x - from.x)), y = Math.max(0, Math.floor(line.y - from.y));
      const w = Math.min(picture.width, Math.ceil(line.x - from.x + line.w)) - x, h = Math.min(picture.height, Math.ceil(line.y - from.y + line.h)) - y;
      if (w < 1 || h < 1) continue;
      const { data } = paper.getImageData(x, y, w, h), ground: number[] = [];
      for (let i = 0; i < data.length; i += 4) ground.push(luminance(data[i], data[i + 1], data[i + 2]));
      ground.sort((a, b) => a - b);
      const [r, g, b] = line.color.match(/[\d.]+/g)!.map(Number), ink = luminance(r, g, b);
      const against = (part: number) => {
        const other = ground[Math.round((ground.length - 1) * part)];
        return (Math.max(ink, other) + 0.05) / (Math.min(ink, other) + 0.05);
      };
      // light letters get lost in the brightest part of the ground, dark ones in the darkest. A single star or spark is not ground
      const ratio = Math.min(against(0.03), against(0.97)), needs = line.size >= 24 || (line.size >= 18.66 && line.weight >= 700) ? 3 : 4.5;
      if (ratio < needs) found.push(`${ratio.toFixed(2)} to 1 instead of ${needs}, ${Math.round(line.y)} px down: ${line.text.trim()}`);
    }
    return found;
  }, { png: shot.toString("base64"), lines, from });
}
