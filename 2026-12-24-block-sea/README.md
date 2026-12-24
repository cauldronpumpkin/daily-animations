# Block sea — a paper boat on a cube of ocean

A cut-out block of sea made of 196 moving blocks. Swells roll through it, a paper boat rides them around a striped lighthouse, gulls circle and fish swim behind the glass. Tap the water and rings spread out while the boat sails over to look; switch the theme and day fades to dusk and then night, when the lighthouse beam sweeps the waves. Isometric 3D on canvas 2D in one dependency-free web component (`block-sea.js`, ~33 KB unminified).

Catalogue: scenery, isometric diorama · canvas 2D, 3D projection, wave simulation · lagoon turquoise, sand, coral, white

## Embed
```html
<script src="block-sea.js"></script>
<block-sea theme="lagoon" style="width:480px;height:360px"></block-sea>
```
The background is transparent and it stays centred in a box of any shape. Good for an empty state, an onboarding page or a weather or travel screen. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## States and inputs
- themes: `lagoon` (day), `dusk` and `midnight`; changing it cross-fades every colour
- move the pointer over the water: a swell rises under it
- tap or click: a splash, spreading rings, and the boat comes over, waits a moment and goes back to its round
- `calm` flattens the sea, from 0 (lively) to 1 (still)

## API
- Attributes: `theme`, `calm` (0 to 1), `speed` (1 = normal, 0 = still), `decorative` (ignores the pointer and is hidden from screen readers).
- Property: `el.theme`. Method: `el.splash(x, y)` with 0..1 box coordinates (anywhere on the water when left out).
- Event: `splash` (`detail.x`, `detail.y`) when someone taps the water or presses Enter or Space.

## Good to know
- It can be focused, and Enter or Space makes a splash, unless it is `decorative`. Focus ring colour: `--block-sea-focus-ring`.
- The boat is real 3D: it turns, pitches and rolls with the water, and steers around the rocks.
- Draws at the screen's pixel density, pauses off screen or in a background tab, and stops when removed from the page.
- Respects prefers-reduced-motion: a still scene; a tap makes one gentle set of rings that settles.

## Files
- block-sea.js: the component (its scene engine also runs in Node with @napi-rs/canvas)
- preview.js: renders the demo video with that same drawing code (@napi-rs/canvas + ffmpeg)
- block-sea-demo.mp4 / block-sea-demo.gif: 20-second demo (splashes and all three themes)
- poster.png: still frame
- index.html: playground with themes, a calm slider and an event log
