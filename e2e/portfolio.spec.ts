import type { Page } from "@playwright/test";
import { about, certificates, contact, credits, enlab, profile, projects, type Project } from "../lib/portfolio";
import {
  casePages, expect, expectNoSidewaysScroll, filmIs, finger, forgive, hardToRead, linesOf, missingPictures, notIn, nowhere, openStills, openUnlit,
  pages, pauseOf, pretendCard, printedOver, readThrough, scrollThrough, sizes, smallTargets, stayHere, stopsOf, tabThrough, test, watch,
} from "./site";

const words = {
  home: [
    profile.name, profile.intro,
    ...projects.flatMap((project) => [
      project.title, project.line, project.claim, project.pitch, `${project.kind}, ${project.date.replace(/^Since/, "since")}`, ...(project.ranking ? [project.ranking.place, project.ranking.where, project.ranking.when] : []), project.shot?.caption ?? "", project.ending?.caption ?? "", ...(project.ending?.session ?? []).map(([, text]) => text),
      ...(project.captions ?? []).map((caption) => caption.text),
    ]),
    about.heading, about.body, ...[...about.captions.storm, ...about.captions.window].map((caption) => caption.text), about.degree, about.tools, about.also,
    enlab.title, enlab.kind, enlab.line, enlab.role, ...enlab.body,
    ...certificates.flatMap((course) => [course.title, `${course.issuer}, ${course.date}`]),
    contact.heading, contact.body, profile.email, credits.ridge,
  ],
  study: (project: Project) => [
    project.title, project.summary, project.part, project.date, (project.stack ?? project.connects ?? []).join(", "),
    project.problem.statement, project.problem.detail, project.solution.statement, project.solution.detail,
    ...(project.run ? [project.run.title, project.run.statement, ...project.run.session.map(([, text]) => text), project.run.detail] : []),
    ...project.steps.flatMap((step) => [step.title, step.detail, step.command ?? "", step.reply ?? "", step.otherwise ?? ""]),
    ...project.built.flatMap((part) => [part.title, part.body]),
    project.results.statement, ...(project.results.figures ?? []).flatMap((figure) => [figure.value, figure.label]), ...project.results.list,
    ...project.screens.map((screen) => screen.caption ?? ""), project.origin?.name ?? "", project.data?.name ?? "",
  ],
};
const wordsFor = (path: string) => (path === "/" ? words.home : words.study(projects[casePages.indexOf(path)]));

/** The list of work under the name. */
const index = (page: Page) => page.getByRole("heading", { name: "Work", exact: true }).locator("xpath=..").getByRole("link");

// ---- every page ----------------------------------------------------------------------------------------------------

for (const path of pages) {
  test(`${path} loads whole, with its pictures and its headings in order`, async ({ page }) => {
    const answer = await openStills(page, path);
    expect(answer?.status()).toBe(200);
    await expect(page).toHaveTitle(/Himanshu Kumar/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await scrollThrough(page);
    expect(await missingPictures(page), "pictures that did not arrive").toEqual([]);

    // a still only stands in for a scene. Every other picture says what it shows
    const silent = await page.locator("img").evaluateAll((images) => images.filter((image) => !image.closest(".still") && !image.getAttribute("alt")?.trim()).map((image) => image.getAttribute("src")));
    expect(silent, "pictures without a description").toEqual([]);

    const levels = await page.locator("h1, h2, h3, h4, h5, h6").evaluateAll((headings) => headings.map((heading) => Number(heading.tagName[1])));
    expect(levels[0], "the first heading is the title").toBe(1);
    expect(levels.filter((level) => level === 1), "there is one title").toHaveLength(1);
    levels.forEach((level, i) => {
      if (i > 0) expect(level, `heading ${i + 1} is at most one level below the one before it`).toBeLessThanOrEqual(levels[i - 1] + 1);
    });
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(1);
  });
}

test("the home page says who this is, what they do and how to reach them", async ({ page }) => {
  await openStills(page, "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Himanshu Kumar");
  await expect(page.getByText("Founder of DVIndex, the AI data engineer that hit rank 5 on a UC Berkeley benchmark.")).toBeVisible();
  await expect(page.getByRole("heading", { name: contact.heading })).toBeVisible();
  await expect(page.getByRole("link", { name: "himanshukumar8213321@gmail.com" })).toHaveAttribute("href", "mailto:himanshukumar8213321@gmail.com");
  await expect(page.getByRole("link", { name: /^LinkedIn/ })).toHaveAttribute("href", "https://www.linkedin.com/in/himanshu-kumar70");
  await expect(page.getByRole("link", { name: /^GitHub/ })).toHaveAttribute("href", "https://github.com/Legend398");
});

for (const [name, open] of [["as stills", openStills], ["while the film loads", openUnlit]] as const) test(`the first screen ${name} has the name, the line under it and both ways on`, async ({ page }) => {
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await open(page, "/");
    for (const part of [
      page.getByRole("heading", { level: 1 }),
      page.getByText(profile.intro),
      page.getByRole("link", { name: "See the work" }),
      page.getByRole("main").getByRole("link", { name: /^Resume/ }).first(),
    ]) await expect(part).toBeInViewport({ ratio: 1 });
  }
});

test("the moon over the mountains is there before the film, on every shape of screen", async ({ page }) => {
  // not even the picture has to arrive for that. A very small one is written into the page
  const [html] = await Promise.all([page.request.get("/").then((answer) => answer.text()), openUnlit(page, "/")]);
  expect(html.match(/--stamp-(tall|wide):url\(data:image\/webp;base64,/g)).toHaveLength(2);
  const picture = page.locator(".still.opens img"), taken = new Set<string>();
  for (const [width, height] of [[360, 640], [390, 664], [390, 844], [412, 785], [844, 390], [802, 293], [768, 1024], [820, 1106], [800, 900], [1024, 768], [1097, 490], [1280, 720], [1440, 900], [1920, 950], [2560, 1080]]) {
    await page.setViewportSize({ width, height });
    const size = `${width} by ${height}`, look = () => picture.evaluate((image: HTMLImageElement) => {
      const { x, y, right, bottom } = image.getBoundingClientRect(), there = image.complete && image.naturalWidth > 0 && image.checkVisibility({ opacityProperty: true });
      return { fills: there && x <= 0 && y <= 0 && right >= innerWidth && bottom >= innerHeight, shown: ((right - x) / (bottom - y)) / (image.naturalWidth / image.naturalHeight), file: image.currentSrc };
    });
    await expect.poll(async () => (await look()).fills, `it fills ${size}`).toBe(true);
    // as high as the film, with a little missing at the sides, or more on a phone that lies on its side. The browser may still be changing from one to the other
    await expect.poll(async () => { const { shown } = await look(); return shown > (height > 480 ? 0.79 : 0.6) && shown < 1.01; }, `it is the one for ${size}`).toBe(true);
    taken.add((await look()).file);
  }
  expect(taken.size, "a picture of its own for every shape").toBeGreaterThan(8);

  // a case study opens in its own place, out of focus until the film is there, from edge to edge as well
  await openUnlit(page, casePages[0]);
  await page.setViewportSize({ width: 1920, height: 950 });
  expect(await page.locator(".still.opens").evaluate((still) => { const { left, right, bottom } = still.getBoundingClientRect(); return left <= 0 && right >= document.documentElement.clientWidth && bottom >= innerHeight; }), "it fills the screen").toBe(true);
});

test("the resume link gives the PDF", async ({ page, request }) => {
  await openStills(page, "/");
  const links = page.getByRole("link", { name: /Resume/ });
  await expect(links).toHaveCount(3);
  for (const link of await links.all()) await expect(link).toHaveAttribute("href", "/Himanshu-Kumar-Resume-2026.pdf");
  const answer = await request.get("/Himanshu-Kumar-Resume-2026.pdf");
  expect(answer.status()).toBe(200);
  expect(answer.headers()["content-type"]).toBe("application/pdf");
  const file = await answer.body();
  expect(file.subarray(0, 5).toString()).toBe("%PDF-");
  expect(file.byteLength).toBeGreaterThan(50_000);
});

// a link from a social network often adds a query to the address
for (const from of ["/", "/?utm_source=linkedin", "/work/stocklane/"]) {
  test(`from ${from} the menu leads to the work, the introduction and the contact details, as often as it is used`, async ({ page }) => {
    const menu = page.getByRole("navigation", { name: "Main" });
    for (const [link, arrival] of [
      ["Work", index(page).first()],
      ["About", page.getByRole("heading", { name: about.heading })],
      ["Contact", page.getByRole("heading", { name: contact.heading })],
    ] as const) {
      await openStills(page, from);
      await menu.getByRole("link", { name: link, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`^[^#]*/(\\?utm_source=linkedin)?#${link.toLowerCase()}$`));
      await expect.soft(arrival, `${link}, the first time`).toBeInViewport();
      // read on, then press it again
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
      await menu.getByRole("link", { name: link, exact: true }).click();
      await expect.soft(arrival, `${link}, again from further down`).toBeInViewport();
    }
  });
}

test("the list of work leads to every project, and from there to its case study", async ({ page }) => {
  await openStills(page, "/");
  await expect(index(page).locator("strong")).toHaveText(["DVIndex", "Enlab", "Loop Engineering", "Stocklane", "Credit Risk Explorer"]);
  for (const link of await index(page).all()) {
    const target = await link.getAttribute("href"), title = await link.locator("strong").innerText();
    await link.click();
    const place = page.locator(target!);
    await expect(place).toBeInViewport();
    // over a project stands its poster line, and the text under that has its name in bold
    await expect(place.locator("h2, .words strong").filter({ hasText: title })).toBeInViewport();
  }
  for (const project of projects) {
    await page.goto("/");
    await page.getByRole("link", { name: `Read the ${project.title} case study` }).first().click();
    await expect(page).toHaveURL(`/work/${project.slug}/`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(project.title);
  }
});

for (const [way, steps] of [
  ["scrolling", []],
  ["the list of work", ["See the work", /^Stocklane/]],
] as const) {
  test(`after a case study found by ${way}, Back leads to the same place`, async ({ page }) => {
    await openStills(page, "/");
    for (const step of steps) await page.getByRole("main").getByRole("link", { name: step }).first().click();
    const link = page.getByRole("link", { name: "Read the Stocklane case study" }).first();
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Stocklane");
    await page.goBack();
    await expect(page).toHaveURL(steps.length ? "/#stocklane" : "/");
    await expect(page.getByRole("heading", { level: 1 }), "the page changes with the address").toHaveText(profile.name);
    await expect(link).toBeInViewport();
  });
}

test("the home page lists the seven courses with their certificates", async ({ page }) => {
  await openStills(page, "/");
  const courses = page.locator("#education");
  await expect(courses.getByRole("heading", { name: "Courses" })).toBeVisible();
  // the latest three are there to be read, the others for whoever asks
  await expect(courses.getByRole("listitem").filter({ visible: true })).toHaveCount(3);
  await courses.getByText("4 more courses").click();
  await expect(courses.getByRole("listitem").filter({ visible: true })).toHaveCount(7);
  for (const [title, href] of [
    ["AI Agents and Agentic AI Architecture in Python", "https://coursera.org/share/c0c916d553fe7e6a7fcb97218fba584d"],
    ["Supervised Machine Learning: Regression and Classification", "https://coursera.org/share/431044c97afc4385f04a9fdd0218d64a"],
    ["Excel Skills for Business", "https://coursera.org/share/1009d3c01cdd68aef1addeee59c77509"],
    ["R Programming", "https://coursera.org/share/3e9cede70711b7fdbb69a8c01783267e"],
    ["Approximation Algorithms and Linear Programming", "https://coursera.org/share/a784802d0811982b65dcb1bf90edccbb"],
    ["Dynamic Programming, Greedy Algorithms", "https://coursera.org/share/d276b8738e8d9822625ae1b15a98f0f9"],
    ["Algorithms on Strings", "https://coursera.org/share/6547c68a44057688f3f313f827ca8432"],
  ]) await expect(courses.getByRole("link", { name: `${title} (opens in a new tab)`, exact: true })).toHaveAttribute("href", href);
});

// ---- the case studies ----------------------------------------------------------------------------------------------

for (const project of projects) {
  test(`the ${project.title} case study goes from the problem to the results`, async ({ page }) => {
    await openStills(page, `/work/${project.slug}/`);
    const study = page.getByRole("article");
    await expect(study.getByRole("heading", { level: 1 })).toHaveText(project.title);
    await expect(study.getByRole("heading", { level: 2 })).toHaveText(["Problem", "Solution", ...(project.run ? [project.run.title] : []), "How it works", "What I built", "Results"]);
    for (const id of ["problem", "solution", "how-it-works", "what-i-built", "results"]) await expect(study.locator(`#${id}`)).toHaveCount(1);
    await expect(page.locator("#how-it-works ol").getByRole("heading", { level: 3 })).toHaveText(project.steps.map((step) => step.title));
    await expect(page.locator("#constraints, #decisions, #verification, #tradeoffs, #limitations")).toHaveCount(0);
    // the real thing is linked at the start and again at the end
    for (const [name, href] of [[/^Code on GitHub/, project.repository], [/^Try it live/, project.live], [/^Visit/, project.site]] as const) {
      const links = study.getByRole("link", { name });
      await expect(links).toHaveCount(href ? 2 : 0);
      for (const link of await links.all()) await expect(link).toHaveAttribute("href", href!);
    }
    if (project.origin) await expect(study.getByRole("link", { name: project.origin.name })).toHaveAttribute("href", project.origin.url);
  });
}

test("each case study leads on to the next, until they have all been read", async ({ page }) => {
  await openStills(page, casePages[0]);
  const read = [new URL(page.url()).pathname];
  while (read.length < casePages.length) {
    await page.getByRole("navigation", { name: "Next case study" }).getByRole("heading").getByRole("link").click();
    await expect(page).not.toHaveURL(read.at(-1)!);
    read.push(new URL(page.url()).pathname);
  }
  expect([...read].sort()).toEqual([...casePages].sort());
});

test("claims keep the words that make them true", async ({ page }) => {
  for (const [path, claim] of [
    ["/", "my extension to an open-source coding-agent project"],
    ["/work/loop-engineering/", "built on top of an open-source project"],
    // lists move on, so the month stays with the rank
    ["/", "UC Berkeley’s DataAgentBench, October 2026"],
    ["/work/dvindex/", "accuracy on DataAgentBench, October 2026"],
  ]) {
    await openStills(page, path);
    await expect(page.getByText(claim).first(), path).toBeVisible();
  }
});

for (const path of pages) {
  test(`${path} says nothing it should not`, async ({ page }) => {
    await openStills(page, path);
    // everything that was sent, descriptions and data for other machines included
    const sent = await page.content();
    for (const gone of [/résumé/i, /full[- ]stack/i, /Pulsewatch/i, /Innotek/i, /Featured by LPU/i, /limitations/i, /trade[- ]?offs/i, /the honest edge/i, /dependable/i, /thoughtful/i, /\bof 44\b/i, /learning project/i, /not for lending/i, /small(er)? projects?/i, /by mistake/i]) {
      expect(sent, `${gone} is on the page`).not.toMatch(gone);
    }
    // house style: no em dashes, no arrows, no dots between words
    const shown = await page.evaluate(() => [
      document.title, document.querySelector("meta[name=description]")?.getAttribute("content"), document.body.innerText,
      ...[...document.querySelectorAll("[alt], [aria-label]")].map((element) => element.getAttribute("alt") ?? element.getAttribute("aria-label")),
    ].join("\n"));
    expect(shown.split("\n").filter((line) => /[\u2014\u00b7\u2190-\u21ff]/.test(line))).toEqual([]);
  });
}

// ---- every size ----------------------------------------------------------------------------------------------------

// 720 px is what is left of 1440 when somebody zooms in to 200 percent
for (const size of [...sizes, { width: 720, height: 450 }]) {
  for (const [name, open] of [["the page as stills", openStills], ["the page as film", openUnlit]] as const) {
    test(`at ${size.width} px ${name} never scrolls sideways, and no line is cut off or printed over another`, async ({ page }) => {
      await page.setViewportSize(size);
      for (const path of pages) {
        await open(page, path);
        await expectNoSidewaysScroll(page);
        const lines = await linesOf(page), cut = lines.filter((line) => line.x < -0.5 || line.x + line.w > size.width + 0.5);
        expect.soft(cut.map((line) => line.text), `lines that are cut off on ${path}`).toEqual([]);
        // in the film's layout, words further down come and go with their scene: see the next tests
        const together = open === openUnlit ? lines.filter((line) => line.y < size.height) : lines;
        expect.soft(printedOver(together), `words on top of each other on ${path}`).toEqual([]);
      }
    });
  }
}

for (const [width, height, what] of [
  [320, 568, "a small phone"], [390, 664, "a phone"], [844, 390, "a phone on its side"], [768, 1024, "a tablet"], [1280, 620, "a laptop"], [1097, 490, "a low window"], [720, 450, "a laptop zoomed to 200 percent"],
] as const) {
  test(`on ${what}, every line of the film can be seen whole, and none stands on another`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const path of pages) {
      await openUnlit(page, path);
      const { shown, never, clashes } = await readThrough(page);
      // there the tools are not on the page but on the timber of the room
      const there = wordsFor(path).filter((sentence) => sentence !== about.tools);
      // and on a low screen the smaller projects are told about in their own places, not in the list
      const short = height <= 550 ? projects.slice(1).map((project) => project.line) : [];
      expect.soft(notIn(shown, there.filter((sentence) => !short.includes(sentence))), `never up on ${path}`).toEqual([]);
      expect.soft(never, `never whole on ${path}`).toEqual([]);
      expect.soft(clashes, `on top of each other on ${path}`).toEqual([]);
      await page.unrouteAll();
    }
  });
}

test("the whole list of work is there in a low window too", async ({ page }) => {
  await openUnlit(page, "/");
  const last = page.locator(".workList li").last();
  for (const [width, height] of [[640, 360], [667, 375], [844, 390], [360, 520], [360, 560], [1097, 490], [1280, 540], [1280, 600]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, document.getElementById("work")!.getBoundingClientRect().top + scrollY));
    const end = async () => { const list = await last.boundingBox(); return height - list!.y - list!.height; };
    await expect.poll(end, `it ends inside the window at ${width} by ${height}`).toBeGreaterThanOrEqual(0);
    await expect(last).toBeInViewport({ ratio: 1 });
  }
});

test("everything to press is at least 44 px high and wide on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const small = new Map<string, string>();
  const measure = async () => {
    for (const target of await smallTargets(page)) if (!small.has(target)) small.set(target, new URL(page.url()).pathname);
  };
  for (const path of pages) {
    await openStills(page, path);
    await measure();
    await openUnlit(page, path);
    await measure();
    await page.unrouteAll();
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await filmIs(page, "ask");
  await measure();
  expect([...small].map(([target, path]) => `${target}, first seen on ${path}`)).toEqual([]);
});

for (const size of [sizes[1], sizes[3]]) {
  test(`at ${size.width} px, words can be read before the film has arrived`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize(size);
    for (const path of pages) {
      await openUnlit(page, path);
      const hard = new Set<string>();
      await readThrough(page, async () => (await hardToRead(page, page, { fullPage: false })).forEach((line) => hard.add(line)));
      expect.soft([...hard], `hard to read on ${path}`).toEqual([]);
      await page.unrouteAll();
    }
  });
}

test.describe("with a finger", () => {
  test.use({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true });

  test("one swipe leads to the next stop, whether it is short or long", async ({ page }) => {
    for (const path of ["/", casePages[0]]) {
      await openUnlit(page, path);
      const stops = await stopsOf(page), swipe = await finger(page), here = () => page.evaluate(() => Math.round(scrollY));
      for (const [i, far] of [120, 420, 120, 420].entries()) {
        await swipe(far);
        await expect.poll(here, `${path}: swipe ${i + 1}, ${far} px long`).toBe(stops[i + 1]);
        // and it stays there
        await page.waitForTimeout(400);
        expect(await here()).toBe(stops[i + 1]);
      }
      // whoever is in a hurry gets on faster
      await swipe(300);
      await page.waitForTimeout(200);
      await swipe(300);
      await expect.poll(here, `${path}: two swipes, one right after the other`).toBeGreaterThanOrEqual(stops[6]);
      await page.unrouteAll();
    }
  });
});

// ---- the keyboard --------------------------------------------------------------------------------------------------

for (const width of [390, 1280]) {
  test(`at ${width} px, a page ends where its last words are`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 664 : 720 });
    for (const path of pages) {
      await openUnlit(page, path);
      const last = (await stopsOf(page)).at(-1)!, end = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      expect(Math.abs(end - last), `${path} ends ${end - last} px after its last stop`).toBeLessThan(2);
    }
  });
}

test("Space goes from stop to stop, also through words that are taller than the screen", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 450 });
  await openUnlit(page, casePages[3]);
  const stops = await stopsOf(page), seen = new Set<number>(), here = () => page.evaluate(() => Math.round(scrollY));
  const over = await page.locator("[data-over]").count(), last = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (let press = 0; press < stops.length + over + 2 && (await here()) < Math.min(last, stops.at(-1)!) - 2; press++) {
    const y = await here();
    await page.keyboard.press("Space");
    await expect.poll(here).toBeGreaterThan(y);
    let before = -1;
    await expect.poll(async () => { const now = await here(), same = now === before; before = now; return same; }, "it comes to rest").toBe(true);
    seen.add(await here());
  }
  expect(stops.slice(1).filter((stop) => ![...seen].some((y) => Math.abs(y - stop) < 3)), "stops it went past").toEqual([]);
  await page.keyboard.press("Shift+Space");
  await expect.poll(here).toBeLessThan(stops.at(-1)! - 2);
});

test("the first Tab offers to skip the menu", async ({ page }) => {
  await openStills(page, casePages[0]);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main-content$/);
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest("main"))), "the next stop is in the page itself").toBe(true);
});

for (const width of [390, 1440]) {
  test(`at ${width} px, Tab reaches everything in order and shows where it is`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const path of ["/", casePages[1]]) {
      await openStills(page, path);
      const { stops, order, hidden } = await tabThrough(page, 300);
      expect(stops).toBeGreaterThan(5);
      expect(order, `${path}: every stop once, in the order of the page`).toEqual(Array.from({ length: stops }, (_, i) => i));
      expect(hidden, `${path}: stops nobody can see`).toEqual([]);
    }
  });
}

test("a thin line at the top edge fills on the way through a page", async ({ page }) => {
  const line = page.locator(".way"), part = () => line.evaluate((element) => Number(element.style.getPropertyValue("--way")));
  /** How much of it is lit, as it is drawn. */
  const lit = () => line.evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element, "::after").transform).a);
  for (const path of ["/", casePages[0]]) {
    await openUnlit(page, path);
    for (const { width, height } of [sizes[1], sizes[3]]) {
      await page.setViewportSize({ width, height });
      expect(await line.boundingBox(), `${path} at ${width} px`).toEqual({ x: 0, y: 0, width, height: 2 });
      // nobody presses it or hears of it, and it covers nothing that can be pressed
      await expect(line).toHaveAttribute("aria-hidden", "true");
      await expect(line).toHaveCSS("pointer-events", "none");
      // the way from the room into the open is one of the acts, but nobody stops there
      const acts = await page.locator("[data-play]").evaluateAll((all) => all.map((act) => (act as HTMLElement).dataset.passing === undefined));
      const which = acts.flatMap((stop, i) => (stop ? [i] : [])), stops = await stopsOf(page), filled: number[] = [];
      for (const [i, y] of stops.entries()) {
        await page.evaluate((to) => scrollTo(0, to), y);
        // what plays at a stop fills the way to the next one
        await expect.poll(async () => Math.floor((await part()) * (acts.length - 1) + 0.01), `${path} at ${width} px, stop ${i + 1} of ${stops.length}`).toBe(which[i]);
        let before = -1;
        await expect.poll(async () => { const now = await part(), same = now === before; before = now; return same; }, "it comes to rest").toBe(true);
        expect(await lit()).toBeCloseTo(before, 2);
        filled.push(before);
      }
      // the title of a case study plays for a moment by itself
      expect(filled[0], "as good as empty at the start").toBeLessThan(0.03);
      expect(filled.at(-1), "full at the end").toBe(1);
      expect(filled, "it only ever fills").toEqual([...filled].sort((a, b) => a - b));
    }
    await page.unrouteAll();
    // the stills have the same line. There the browser moves it along with the page
    await openStills(page, path);
    await expect.poll(lit).toBeCloseTo(0, 2);
    await page.evaluate(() => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 2));
    await expect.poll(lit).toBeCloseTo(0.5, 1);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(lit).toBeCloseTo(1, 2);
  }
});

test("nothing on the picture looks like a video player, or tells anybody what to do", async ({ page }) => {
  // everything that lies on the picture is outside <main>. In it there is a real recording of DVIndex, and a button that plays that
  const buttons = page.getByRole("button", { name: /play|pause|stop|move|sound|mute/i }).and(page.locator("button:not(main *)"));
  for (const path of ["/", casePages[0]]) {
    await openUnlit(page, path);
    for (const size of [sizes[1], sizes[3]]) {
      await page.setViewportSize(size);
      await expect(buttons, `${path} at ${size.width} px`).toHaveText(["Pause the picture"]);
      await expect(buttons, `${path} at ${size.width} px, for nobody to see`).not.toBeInViewport();
      await expect(page.getByRole("slider", { name: "Move the moon" })).toHaveCount(size.width < 760 ? 0 : 1);
      if (size.width >= 760) await expect(page.locator(".controls"), "a hand moves the moon itself").toHaveCSS("opacity", "0");
      // the first screen has the menu and its own words, and nothing else
      const own = (await linesOf(page)).filter((line) => line.floats && line.y < size.height).map((line) => line.text.trim());
      expect(own.filter((text) => !/^(Himanshu|Kumar|Himanshu Kumar|Work|About|Resume|Contact)$/.test(text)), `${path} at ${size.width} px`).toEqual([]);
      await expect(page.getByText(/scroll|swipe/i)).toHaveCount(0);
    }
  }
});

test("the keyboard pauses the film and moves the moon, and the pause is kept", async ({ page }) => {
  await openUnlit(page, "/");
  // the second thing it gets to, right after the way past the menu
  const pause = pauseOf(page);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(pause).toBeFocused();
  await expect(pause, "it shows for whoever got to it").toBeInViewport({ ratio: 1 });
  await expect(pause).toHaveText("Pause the picture");
  await page.keyboard.press("Space");
  await expect(pause).toHaveText("Let the picture move");

  const moon = page.getByRole("slider", { name: "Move the moon" });
  await moon.focus();
  await expect(page.locator(".controls"), "it shows for whoever got to it").toHaveCSS("opacity", "1");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(moon).toHaveValue("3");
  await page.keyboard.press("Home");
  await expect(moon).toHaveValue("-100");
  await page.keyboard.press("End");
  await expect(moon).toHaveValue("100");

  await page.goto(`${casePages[0]}?film=on`);
  await expect(pause, "still paused on another page").toHaveText("Let the picture move");
  await pause.press("Space");
  await expect(pause).toHaveText("Pause the picture");
});

// ---- whoever cannot or does not want to see the film ---------------------------------------------------------------

test.describe("with reduced motion", () => {
  test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: "reduce" }));

  test("there are still pictures, and nothing of the film is downloaded", async ({ page }) => {
    const asked: string[] = [];
    page.on("request", (request) => asked.push(new URL(request.url()).pathname));
    for (const path of pages) {
      await page.goto(path);
      await filmIs(page, "ask");
      await expect(page.locator(".still img").first()).toBeVisible();
      await expect(page.locator("canvas")).toBeHidden();
      await scrollThrough(page);
      const first = await page.screenshot();
      await page.waitForTimeout(700);
      expect((await page.screenshot()).equals(first), `${path} keeps still`).toBe(true);
    }
    const world = asked.filter((path) => path.startsWith("/world/"));
    expect(world.length).toBeGreaterThan(5);
    expect(world.filter((path) => !path.startsWith("/world/stills/"))).toEqual([]);
  });

  test("whoever takes their time still has the choice", async ({ page }) => {
    await page.clock.install();
    await page.goto("/");
    await filmIs(page, "ask");
    // a film that never comes makes way for the stills. Nobody has asked for one here, so there is nothing to give up
    await page.clock.runFor(20_000);
    await filmIs(page, "ask");
    await expect(page.getByRole("button", { name: "Play the moving version" })).toBeInViewport({ ratio: 1 });
  });

  test("a button plays the film and stops it again, and the choice is kept", async ({ page }) => {
    await pretendCard(page);
    await page.route(/\/world\/[^/]+\.(png|webp|bin)$/, () => undefined);
    await page.goto("/");
    await filmIs(page, "ask");
    const play = page.getByRole("button", { name: "Play the moving version" });
    for (const size of [sizes[1], sizes[3]]) {
      await page.setViewportSize(size);
      await expect(play).toBeInViewport({ ratio: 1 });
      // and it lies on nothing else there is to press
      for (const name of ["See the work", "Resume (PDF)"]) await page.getByRole("main").getByRole("link", { name }).first().click({ trial: true });
    }
    await play.click();
    await filmIs(page, "on");
    await expect(play).toHaveCount(0);
    // whoever is better off without motion can always see how to stop it
    const stop = page.getByRole("button", { name: "Stop the motion" });
    await expect(stop, "the keyboard is still at the same button").toBeFocused();
    await page.goto("/#credit");
    await expect(page.getByRole("heading", { name: projects[3].claim })).toBeInViewport();
    // from then on the page keeps its place when the window changes
    await expect(page.locator("html")).toHaveAttribute("data-told");
    for (const size of [sizes[0], sizes[1], sizes[3]]) {
      await page.setViewportSize(size);
      await expect(stop).toBeInViewport({ ratio: 1 });
      const under = () => stop.evaluate((button) => {
        const own = button.getBoundingClientRect();
        return [...document.querySelectorAll("main a, main button")].filter((other) => {
          const box = other.getBoundingClientRect();
          return other.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && box.width > 0 && box.left < own.right && box.right > own.left && box.top < own.bottom && box.bottom > own.top;
        }).map((other) => other.textContent);
      });
      await expect.poll(under, `it lies on nothing else there is to press at ${size.width} px`).toEqual([]);
    }
    await stop.click();
    await filmIs(page, "ask");
    await expect(play).toBeFocused();
    await expect(page.locator("#credit .still"), "the same place, now as a still").toBeInViewport();
    await page.goto(casePages[0]);
    await filmIs(page, "ask");
  });
});

test("without WebGL the stills take over", async ({ playwright, launchOptions, baseURL }) => {
  const browser = await playwright.chromium.launch({ ...launchOptions, args: [...launchOptions.args ?? [], "--disable-3d-apis"] });
  try {
    const context = await browser.newContext({ baseURL });
    await stayHere(context);
    const problems = watch(context), page = await context.newPage();
    for (const path of ["/", casePages[0]]) {
      await page.goto(path);
      await filmIs(page, "none");
      expect(await page.evaluate(() => document.createElement("canvas").getContext("webgl2"))).toBeNull();
      await expect(page.locator(".still img").first()).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(pauseOf(page)).toHaveCount(0);
    }
    expect(problems).toEqual([]);
  } finally {
    await browser.close();
  }
});

test("if the world cannot be fetched, the stills take over", async ({ page, problems }) => {
  await page.route("**/world/ridge.webp", (route) => route.abort());
  await page.goto("/?film=on");
  await filmIs(page, "none");
  await expect(page.locator(".still img").first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  forgive(problems, /ridge\.webp|ERR_FAILED/);
});

for (const size of sizes) {
  test.describe(`without JavaScript at ${size.width} px`, () => {
    test.use({ javaScriptEnabled: false, viewport: size });

    test("every word is there and can be read", async ({ page, playwright, launchOptions }) => {
      const browser = await playwright.chromium.launch(launchOptions);
      try {
        const desk = await browser.newPage();
        for (const path of pages) {
          await page.goto(path);
          await scrollThrough(page);
          const shown = await linesOf(page), folded = certificates.slice(3).flatMap((course) => [course.title, `${course.issuer}, ${course.date}`]);
          expect(notIn(shown, wordsFor(path).filter((sentence) => !folded.includes(sentence))), `missing from ${path}`).toEqual([]);
          expect.soft(await hardToRead(page, desk), `hard to read on ${path}`).toEqual([]);
        }
      } finally {
        await browser.close();
      }
    });
  });
}

// ---- addresses -----------------------------------------------------------------------------------------------------

test("an address nobody has answers 404, with a page that is whole and leads back", async ({ page, problems }) => {
  for (const [path, size] of [...sizes.map((size) => [nowhere, size] as const), ["/work/pulsewatch", sizes[3]] as const]) {
    await page.setViewportSize(size);
    const answer = await openStills(page, path);
    expect(answer?.status()).toBe(404);
    // the browser reports the answer to the address itself. Nothing else may be missing
    forgive(problems, new RegExp(`(answer 404|404 \\(Not Found\\)).*${path}`));
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("404. This path isn’t on the map.");
    await expectNoSidewaysScroll(page);
    await scrollThrough(page);
    expect.soft(await missingPictures(page), "pictures that did not arrive").toEqual([]);
    expect.soft(await hardToRead(page, page), `hard to read at ${size.width} px`).toEqual([]);
    expect.soft(await smallTargets(page, "main")).toEqual([]);
  }
  await page.getByRole("main").getByRole("link", { name: "Back to the start" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(profile.name);
});

test("search engines and link previews get what they need", async ({ page, request }) => {
  for (const path of pages) {
    await openStills(page, path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://legend398.github.io${path}`);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    const image = new URL((await page.locator('meta[property="og:image"]').getAttribute("content"))!);
    expect(image.origin).toBe("https://legend398.github.io");
    const picture = await request.get(image.pathname);
    expect(picture.status(), image.pathname).toBe(200);
    expect(picture.headers()["content-type"]).toMatch(/^image\/(jpeg|png)$/);
    expect((await picture.body()).byteLength).toBeGreaterThan(10_000);
  }
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const project of projects) expect(sitemap).toContain(`https://legend398.github.io/work/${project.slug}`);
  expect(sitemap).not.toContain("pulsewatch");
  expect(await (await request.get("/robots.txt")).text()).toContain("Sitemap: https://legend398.github.io/sitemap.xml");

  await page.goto("/");
  const manifest = await request.get((await page.locator('link[rel="manifest"]').getAttribute("href"))!);
  const { icons } = await manifest.json() as { icons: { src: string; type: string }[] };
  expect(icons.length).toBeGreaterThan(0);
  for (const icon of [...icons.map(({ src }) => src), (await page.locator('link[rel="icon"]').first().getAttribute("href"))!]) {
    const answer = await request.get(icon);
    expect(answer.status(), icon).toBe(200);
    expect(answer.headers()["content-type"], icon).toMatch(/^image\//);
  }
});
