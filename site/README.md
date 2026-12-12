# Gallery site

The gallery at https://cauldronpumpkin.github.io/daily-animations/ is built from the animation folders on `main`.
Every push to `main` (for example a merged animation PR) rebuilds and redeploys it through
`.github/workflows/pages.yml`. Pull requests run the same build as a check, without deploying.

Nothing needs to be registered: a new folder shows up on its own once it is merged.

## What a folder needs to appear

A top-level folder `<YYYY-MM-DD>-<slug>/` (the date prefix sets the "Added" date and sort order) with:

- `README.md` whose
  - first `# ` heading is the name, optionally followed by ` — short subtitle`, e.g. `# Ember Fox — sleepy fox mascot`
  - first paragraph under the heading is the one-line description shown on the page
  - has a line starting `Catalogue:` with `type · technique · palette`, e.g.
    `Catalogue: mascot · SVG, springs · ember orange, cream` (also accepted: `type: …, technique: …, palette: …`,
    or a CATALOGUE.md table row)
  - has a fenced `html` block with the embed code: a `<script src="file.js">` and the custom element tag with
    its attributes. The gallery mounts that same element in its cards.
- the web component JS file named in that `<script src>`. It must size itself to its box (the gallery sets
  `width:100%;height:100%`) and stop its animation loop in `disconnectedCallback`, because the gallery detaches
  previews that scroll off screen.
- optional: one `.mp4` preview (shown in the Video tab), a `.gif` (linked for download, not copied to the site,
  to keep the site small), `poster.png|jpg|webp` (otherwise a frame is taken from the MP4), and `index.html`
  (shown in the Playground tab).

Folders listed in `site/exclude.json` are skipped (the first explainer sample is), and so is any folder
without a README embed block.

## Build locally

```bash
node site/build.mjs --out _site     # Node 18+, no npm install; ffmpeg optional (poster frames)
python3 -m http.server -d _site 8000
```

## Files

- `build.mjs`: scans folders, parses READMEs, writes `index.html`, `a/<slug>/index.html` and `animations.json`
- `src/site.css`, `src/site.js`, `src/favicon.svg`: copied to `assets/`
- `exclude.json`: folders to leave out
