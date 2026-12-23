# Himanshu Kumar, portfolio

The site at <https://legend398.github.io/>: who Himanshu is, what they have built, four case studies, and how to reach them.

It is told as one film. The page opens on a snowfield at night with a name in the snow, and the dot of the i is a person with a lantern. One swipe, and they start walking. Every project is a place they come to: a sea with lighthouses, a railway, a storehouse and a rope bridge. After that there is a storm, a room with a fire, and the morning.

## How the film works

**The page has stops, and the film plays from one to the next.** It scrolls like any other page. Every section marked `data-stage` names a place, and every element marked `data-play` in it is a stop: it lists the moments of the place that play there, each with its second. One swipe leads to the next stop, and what happens there plays by itself. A thin line along the top edge fills on the way. `lib/acts.ts` has the timing. `components/film/timeline.ts` knows which moment it is, and `components/film/director.ts` asks the world for that picture, brings the words up in step with it, and draws less on a machine that cannot keep up. While the film is paused, scrolling alone moves it.

**The world is drawn live.** `world/world.ts` draws it with three.js on one canvas that stays when you go from page to page. Most places stand on a square of snow, 44 m wide. Its shape is a height map, and moonlight and lantern light are traced through that map, so footprints, letters and drifts cast real shadows. The mountains behind it are the Dhauladhar range, from elevation data.

**Every place is one file in `world/stages`.** For any moment between 0 and 1 it says what the snow looks like, where the camera stands and what the walker does. A place is downloaded shortly before it is needed.

**All words are HTML.** They are on the page with or without the film. How the page is shown is written on the `<html>` element:

| `data-film` | When | What there is |
|---|---|---|
| `on` | the usual case | the film, with nothing on it to press. A mouse or a finger moves the moon. For the keyboard and for screen readers there is a pause button, and on a large screen a slider for the moon, and both only show once somebody gets to them. Whoever came here from `ask` also sees a button that stops the film again |
| `ask` | reduced motion or a data saver is switched on | one still for every place, and a button that plays the film |
| `none` | no WebGL 2, no graphics card, too slow, or the world could not be fetched | the stills |
| not set | JavaScript is off | the stills |

Put `?film=on` at the end of an address to play the film on a machine without a graphics card. It is slow there, but it works.

## Run it

Node 24 is needed.

```
npm install
npm run dev
```

Then open <http://localhost:3000>.

## Test it

```
npx playwright install chromium
npm run verify
```

The first line is needed once. `npm run verify` does everything below in one go:

| Command | What it does |
|---|---|
| `npm run lint` | looks for mistakes in the code |
| `npm run typecheck` | checks the types |
| `npm run verify:pages` | builds the site into `out/` and looks through it: links, pictures, page descriptions, facts that have to be there |
| `npm run test:e2e` | builds the site and tests it in a browser, on the files in `out/` |

`npm run pictures` photographs the first picture of the film for every shape of screen. It is needed when the first place or the words on the first screen change.

`npm run preview:pages` shows `out/` at <http://127.0.0.1:3100> the way GitHub Pages will answer it. To test with a Chromium that is already on the machine, put its path in `CHROMIUM_PATH`.

## Put it online

A push to `main` starts `.github/workflows/deploy-pages.yml`. It builds the site, runs `scripts/verify-pages-export.mjs` on it, and publishes it if nothing is missing. The browser tests are not part of that, so run `npm run verify` before you push.

The site is built for `https://legend398.github.io`. Set `NEXT_PUBLIC_SITE_URL` to build it for another address.

## Change it

| What | Where |
|---|---|
| Words, links, projects, courses | `lib/portfolio.ts` |
| Order of the pages | `app/page.tsx` and `app/work/[slug]/page.tsx` |
| Colours, type, layout | `app/globals.css` |
| Places in the film | `world/stages/` |
| Which part of a place plays beside which part of a case study | `lib/walks.ts` |
| How long everything in the film lasts | `lib/acts.ts` |
| Letters that are part of the world | `world/writing.ts` and the sheets `public/world/words-*.webp` |
| Stills | `public/world/stills/`, a wide and a tall one for every place |
| How much is drawn on which machine | `world/quality.ts` |
| Tests | `e2e/` |

Some words are in the world as well, for example the names of the projects. They are pictures of letters. When you change such a word in `lib/portfolio.ts`, its sheet needs changing too.

[DESIGN.md](DESIGN.md) has the rules of this world. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) says what comes from others.
