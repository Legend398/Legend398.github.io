// Photographs the first picture of the film for every shape of screen in lib/first.ts. Works on the site in out/, so build that first: npm run pictures does both.
import { chromium } from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { BELOW, FIRST } from "../lib/first.ts";

const root = resolve(import.meta.dirname, ".."), out = resolve(root, "out"), to = resolve(root, "public/world/stills"), site = "http://localhost";
const only = process.argv.slice(2), TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
/** Everything the film can draw, whatever this machine is, and none of the grain that is different in every frame. */
const PATCHES = [[/\?"low":"mid"/, '?"high":"high"'], [/uGrain:\{value:\.028\}/, "uGrain:{value:0}"]];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const patched = new Set(), stamps = {};
/** The two that go into the page itself, as small as a stamp. */
const STAMPS = { 53: "tall", 160: "wide" };

/** Browsers put a colour profile into every picture, and that would be most of a stamp. */
function bare(stamp) {
  const file = Buffer.from(stamp.split(",")[1], "base64"), at = file.indexOf("VP8 "), long = file.readUInt32LE(at + 4), image = file.subarray(at, at + 8 + long + (long % 2)), head = Buffer.from("RIFF    WEBP");
  head.writeUInt32LE(4 + image.length, 4);
  return `data:image/webp;base64,${Buffer.concat([head, image]).toString("base64")}`;
}

async function take({ name, screen: [width, height] }) {
  const small = height <= 480 || width / height <= 0.8, wide = small ? Math.min(width > height ? 1600 : 1230, width * 2) : Math.min(1800, Math.round(width * 1.25)), below = small ? BELOW : 1;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: small, isMobile: small });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== site) return route.abort();
    const file = resolve(out, `.${url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname}`);
    if (!existsSync(file)) return route.fulfill({ status: 404 });
    let body = readFileSync(file);
    if (file.endsWith(".js")) for (const [from, by] of PATCHES) if (from.test(body)) { body = body.toString().replace(from, by); patched.add(by); }
    return route.fulfill({ body, contentType: TYPES[extname(file)] ?? "application/octet-stream" });
  });
  await context.addInitScript((tall) => {
    sessionStorage.setItem("film-paused", "yes");
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, options) { return get.call(this, kind, { ...options, preserveDrawingBuffer: true }); };
    // as tall as it can get on a phone
    document.addEventListener("DOMContentLoaded", () => { document.head.append(Object.assign(document.createElement("style"), { textContent: `.film{height:${tall}px!important}` })); });
  }, Math.round(height * below));
  const page = await context.newPage();
  await page.goto(`${site}/?film=on`);
  await page.waitForFunction(() => document.documentElement.dataset.picture === "live", null, { timeout: 90000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  const { url, quality, stamp } = await page.evaluate(async ({ wide, most }) => {
    const film = document.querySelector(".film canvas"), little = document.createElement("canvas");
    const tiny = await createImageBitmap(film, { resizeWidth: film.width > film.height ? 44 : 22, resizeQuality: "high" });
    Object.assign(little, { width: tiny.width, height: tiny.height }).getContext("2d").drawImage(tiny, 0, 0);
    const stamp = little.toDataURL("image/webp", 0.6), sheet = Object.assign(document.createElement("canvas"), { width: wide, height: Math.round((film.height * wide) / film.width) }), pen = sheet.getContext("2d");
    pen.imageSmoothingQuality = "high";
    pen.drawImage(film, 0, 0, sheet.width, sheet.height);
    for (let quality = 0.86; ; quality -= 0.04) {
      const url = sheet.toDataURL("image/webp", quality);
      if (url.length * 0.75 < most || quality < 0.4) return { url, quality, stamp };
    }
  }, { wide, most: (small ? 84 : 120) * 1024 });
  const body = Buffer.from(url.split(",")[1], "base64");
  writeFileSync(resolve(to, `name-${name}.webp`), body);
  console.log(`name-${name}.webp, taken at ${width} by ${height}: ${Math.round(body.length / 1024)} KB, quality ${quality.toFixed(2)}`);
  if (name in STAMPS) stamps[STAMPS[name]] = bare(stamp);
  await context.close();
}

const list = FIRST.filter(({ name }) => !only.length || only.includes(name));
// two at a time: they are drawn without a graphics card
await Promise.all([0, 1].map(async (k) => { for (let i = k; i < list.length; i += 2) await take(list[i]); }));
await browser.close();
if (stamps.tall && stamps.wide) writeFileSync(resolve(root, "lib/stamps.ts"), `/** Written by scripts/first-pictures.mjs. */\nexport const STAMPS = ${JSON.stringify(stamps, ["tall", "wide"], 2).replace(/"(tall|wide)":/g, "$1:").replace(/"\n/, '",\n')};\n`);
if (patched.size < PATCHES.length) throw new Error("The built files have changed. Look for what PATCHES should replace.");
