# Third-party notices

What this site uses from others. The numbers of the versions are in `package-lock.json`, and the full text of every licence comes with its package.

## In the site

### three.js

Draws the world. Copyright 2010-2026 three.js authors. MIT License.
<https://github.com/mrdoob/three.js>

### Next.js and React

Build and run the pages. Next.js: Copyright (c) 2025 Vercel, Inc. React: Copyright (c) Meta Platforms, Inc. and affiliates. Both MIT License.
<https://github.com/vercel/next.js>, <https://github.com/react/react>

### Anek Latin

The typeface, as `app/fonts/anek-latin.woff2`. The letters written into the world (`public/world/words-*.webp`) have its shapes too. Copyright 2021 The Anek Project Authors. SIL Open Font License 1.1, in full in `app/fonts/OFL.txt`.
<https://github.com/EkType/Anek>

### Elevation data

`public/world/ridge.webp` is the Dhauladhar range, 58 km by 30 km, worked out from open elevation data. SRTM data courtesy of the U.S. Geological Survey, via Terrain Tiles on AWS (Mapzen), `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/`.

### Moon map

`public/world/moon.webp` is made from the CGI Moon Kit by NASA's Scientific Visualization Studio.
<https://svs.gsfc.nasa.gov/4720>

The home page gives credit for the elevation data and the moon map in its last lines.

### Google Analytics

Counts visits. `app/layout.tsx` loads its script from googletagmanager.com. It is not part of this repository.

## To build and test it

TypeScript (Apache License 2.0), ESLint (MIT License) and Playwright (Apache License 2.0). Nothing of them is part of the site.

## Still in the repository, no longer used

- `public/fonts/helvetiker_bold.typeface.json`: Helvetiker Bold, Copyright (c) 2004 MAGENTA Ltd. Its permission notice is in the file. The former opening of the home page was made from it: `public/model/hello-particles.bin` and `public/model/hello-particles.svg`, with `scripts/build-hello-particles.mjs` and `scripts/verify-hello-particles.mjs`.
