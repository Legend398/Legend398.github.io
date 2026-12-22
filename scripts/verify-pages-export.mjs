import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";

/**
 * Looks through out/ before every deployment: is everything there, does every link lead somewhere, and does the site
 * still say what it has to say? All problems are listed together, and any one of them stops the deployment.
 */
const out = resolve(import.meta.dirname, "..", "out");
const site = "https://legend398.github.io";
const cases = ["loop-engineering", "stocklane", "credit-risk-explorer"];
const largestWorldFile = 700_000;

if (!existsSync(join(out, "index.html"))) {
  console.error("There is no export in out/. Run npm run build:pages first.");
  process.exit(1);
}

const problems = [];
const check = (ok, problem) => {
  if (!ok) problems.push(problem);
};

/** Every exported file and its size, by the path it is served at. Names are compared letter for letter, as the server does. */
const files = new Map(readdirSync(out, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => {
  const path = join(entry.parentPath, entry.name);
  return [`/${path.slice(out.length + 1).split(sep).join("/")}`, statSync(path).size];
}));
const read = (path) => (files.has(path) ? readFileSync(join(out, path), "utf8") : "");

/** The file GitHub Pages sends for an address, or undefined for a 404. */
function served(path) {
  if (path.endsWith("/")) return files.has(`${path}index.html`) ? `${path}index.html` : undefined;
  return [path, `${path}.html`, `${path}/index.html`].find((file) => files.has(file));
}

// ---- reading HTML --------------------------------------------------------------------------------------------------

const marks = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (text) => text
  .replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, number, name) => (name ? marks[name] ?? whole : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(number))))
  .replace(/\s+/g, " ");
/** The words on a page, without its code. */
const words = (html) => decode(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "));
const attributes = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name.toLowerCase(), decode(value)]));
const tags = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map(([tag]) => attributes(tag));

/** Everything a page points to: links, pictures, scripts, styles, fonts. */
function addresses(html) {
  const list = [];
  for (const tag of tags(html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, "$1"), "[a-z]\\w*")) {
    for (const name of ["href", "src", "poster"]) if (tag[name]) list.push(tag[name]);
    for (const name of ["srcset", "imagesrcset"]) if (tag[name]) list.push(...tag[name].split(",").map((part) => part.trim().split(" ")[0]));
  }
  return list;
}

// ---- pages ---------------------------------------------------------------------------------------------------------

const google = "/googlecc418591f1204068.html";
const lost = new Set(["/404.html", "/404/index.html", "/_not-found/index.html"]);
const htmlFiles = [...files.keys()].filter((path) => path.endsWith(".html") && path !== google);
const pages = htmlFiles.filter((path) => !lost.has(path));
const ids = new Map(htmlFiles.map((path) => [path, new Set([...read(path).matchAll(/\sid="([^"]*)"/g)].map(([, id]) => decode(id)))]));

for (const path of ["/404.html", ...cases.map((slug) => `/work/${slug}/index.html`)]) check(files.has(path), `${path} is missing`);

let links = 0;
for (const file of htmlFiles) {
  const html = read(file), address = file.replace(/index\.html$/, "");
  for (const target of addresses(html)) {
    const url = new URL(target, site + address);
    if (url.origin !== site) continue;
    links++;
    const found = served(decodeURIComponent(url.pathname));
    check(found, `${file} points to ${url.pathname}, which does not exist`);
    if (found && url.hash.length > 1 && ids.has(found)) check(ids.get(found).has(decodeURIComponent(url.hash.slice(1))), `${file} points to ${target}, and there is no such place on that page`);
  }
  check(!/localhost|127\.0\.0\.1/.test(html), `${file} mentions this machine instead of ${site}`);
  check(/<title>[^<]{4,}<\/title>/.test(html), `${file} has no title`);
  check(tags(html, "h1").length === 1, `${file} has ${tags(html, "h1").length} main headings instead of one`);
}

const titles = new Map();
for (const file of pages) {
  const html = read(file), address = file.replace(/index\.html$/, ""), metas = tags(html, "meta");
  const meta = (name) => metas.find((tag) => tag.name === name || tag.property === name)?.content;
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
  check(!titles.has(title), `${file} has the same title as ${titles.get(title)}`);
  titles.set(title, file);
  check((meta("description") ?? "").length > 40, `${file} has no description to speak of`);
  const canonical = tags(html, "link").find((tag) => tag.rel === "canonical")?.href;
  check(canonical === site + address, `${file} gives ${canonical} as its address instead of ${site}${address}`);
  for (const name of ["og:title", "og:description", "og:url", "twitter:card"]) check(meta(name), `${file} has no ${name}`);
  for (const name of ["og:image", "twitter:image"]) {
    const image = meta(name) ? new URL(meta(name), site) : null;
    check(image?.origin === site && files.has(image.pathname), `the ${name} of ${file} does not exist: ${image}`);
    // the server goes by the ending of a name when it says what a file is
    if (image) check(/\.(jpe?g|png)$/.test(image.pathname), `the ${name} of ${file} would not be sent as a picture: ${image.pathname}`);
  }
  // taken off the site on purpose
  const gone = words(html).match(/limitations|trade-?offs|the honest edge|Innotek/i);
  check(!gone, `${file} says "${gone?.[0]}" again`);
}

// ---- what the pages have to say --------------------------------------------------------------------------------------

const home = read("/index.html"), homeWords = words(home), homeLinks = tags(home, "a");
check(homeLinks.some((a) => a.href === "https://dvindex.co.in" && a.target === "_blank"), "the home page does not link to DVIndex");
check(homeWords.includes("Ranked 5th of 44 on DataAgentBench, 2 October 2026"), "the home page does not give the DVIndex ranking with its date");
check(homeLinks.some((a) => /^https:\/\/github\.com\/ucbepic\/DataAgentBench\/blob\/[\da-f]{40}\//.test(a.href)), "the ranking does not link to the leaderboard as it was that day");
for (const slug of cases) {
  check(homeLinks.some((a) => served(new URL(a.href ?? "", `${site}/`).pathname) === `/work/${slug}/index.html`), `the home page does not link to the ${slug} case study`);
  const headings = [...read(`/work/${slug}/index.html`).matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map(([, heading]) => words(heading).trim());
  for (const heading of ["Problem", "Solution", "How it works", "What I built", "Results"]) check(headings.includes(heading), `the ${slug} case study has no section called ${heading}`);
}

const resume = "/Himanshu-Kumar-Resume-2026.pdf";
check(homeLinks.some((a) => a.href === resume), "the home page does not link to the resume");
check(read(resume).startsWith("%PDF-"), "the resume is missing, or it is not a PDF");

// ---- files for machines ---------------------------------------------------------------------------------------------

check(read(google).trim() === "google-site-verification: googlecc418591f1204068.html", "the Google Search Console file is missing or has the wrong token");
check(read("/robots.txt").includes(`Sitemap: ${site}/sitemap.xml`), "robots.txt does not name the sitemap");
check(!/^Disallow:\s*\/\s*$/im.test(read("/robots.txt")), "robots.txt shuts search engines out");

const listed = [...read("/sitemap.xml").matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, address]) => new URL(decode(address)));
for (const url of listed) check(url.origin === site && served(url.pathname), `the sitemap lists ${url}, which does not exist`);
for (const file of pages) check(listed.some((url) => served(url.pathname) === file), `the sitemap does not list ${file}`);

try {
  const { name, icons } = JSON.parse(read("/manifest.webmanifest"));
  check(name && icons?.length, "the manifest has no name or no icon");
  for (const { src } of icons ?? []) check(files.has(src), `the manifest names the icon ${src}, which does not exist`);
} catch {
  problems.push("the manifest is missing or cannot be read");
}

// ---- code, and the files it fetches ---------------------------------------------------------------------------------

const code = [...files.keys()].filter((path) => path.startsWith("/_next/static/") && path.endsWith(".js"));
const wanted = new Set();
for (const file of code) {
  const js = read(file);
  for (const [part] of js.matchAll(/static\/(?:chunks|media|css)\/[\w./~-]+\.(?:js|css|woff2)/g)) check(files.has(`/_next/${part}`), `${file} asks for ${part}, which does not exist`);
  // the world is given bare names of files that live in /world/
  for (const [, path] of js.matchAll(/["'`](\/[\w./-]+\.(?:webp|png|jpe?g|bin|svg|pdf))["'`]/g)) wanted.add(path);
  for (const [, name] of js.matchAll(/["'`]([\w-]+\.(?:webp|png|jpe?g|bin))["'`]/g)) wanted.add(`/world/${name}`);
}
for (const path of wanted) check(files.has(path), `the code asks for ${path}, which does not exist`);
check([...wanted].filter((path) => path.startsWith("/world/")).length > 3, "the code asks for hardly any file in /world/: either the film is gone or this check no longer finds the names");

for (const file of [...files.keys()].filter((path) => path.endsWith(".css"))) {
  for (const [, , target] of read(file).matchAll(/url\((["']?)([^"')]+)\1\)/g)) {
    const url = new URL(target, site + file);
    check(url.protocol === "data:" || files.has(url.pathname), `${file} asks for ${target}, which does not exist`);
  }
}

for (const [path, size] of files) if (path.startsWith("/world/")) check(size <= largestWorldFile, `${path} is ${Math.round(size / 1000)} KB; nothing in /world/ may be larger than ${largestWorldFile / 1000} KB`);

// ---------------------------------------------------------------------------------------------------------------------

if (problems.length) {
  console.error(`The export is not ready to go out:\n\n${[...new Set(problems)].map((problem) => `  ${problem}`).join("\n")}\n`);
  process.exit(1);
}
console.log(`The export is whole: ${pages.length} pages, ${links} links and ${wanted.size} files that the code asks for.`);
