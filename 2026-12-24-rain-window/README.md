# Rain Window — rainy night through fogged glass

City lights glow out of focus behind a misted window while raindrops gather, slip down in little jerks, merge and leave clear trails. Each drop shows the city upside down, the way real water does. Drag on the glass to draw through the fog; it slowly mists over again. Canvas 2D in one dependency-free web component (`rain-window.js`, ~23 KB unminified).

Catalogue: scenery, interactive · canvas 2D, particles, refraction · night indigo, sodium amber, neon pink

## Embed
```html
<script src="rain-window.js"></script>
<rain-window weather="rain" style="width:100%;height:320px"></rain-window>
```
It fills its box at any shape (a wide header, a square card or a full phone screen) and redraws crisply for high-density screens. A calm backdrop for a weather screen, a lock screen, a focus or sleep timer, or a "no connection" empty state. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## States and inputs
- drizzle: a few drops, little movement
- rain: steady drops, regular slides and merges
- storm: heavy drops, a sideways push from the wind and a soft double flash of lightning now and then
- weather changes blend smoothly
- drag: draw through the fog with a finger or the mouse; tap: wipe a spot
- idle: drops keep arriving, sliding and merging; the fog creeps back over anything drawn

## API
- Attributes: `weather` (drizzle, rain, storm), `fog="false"` for clear glass, `interactive="false"` to ignore drawing.
- Property: `el.weather`.
- Methods: `el.wipe(x, y)` with x and y from 0 to 1 across the box, `el.flash()` for a lightning flash.
- Events: `weatherchange` (`detail.weather`).

Tie it to a forecast, for example:
```js
win.weather = mm < 1 ? 'drizzle' : mm < 6 ? 'rain' : 'storm';
```

## Good to know
- Draws into three offscreen layers (city, fog, small beads) and only the moving drops each frame; the pixel budget is capped so large boxes stay smooth.
- Pauses when off screen or in a background tab, and stops its loop when removed from the page.
- Resizing (a phone turning, a responsive layout) keeps the scene: drops, beads and anything drawn on the fog stay put.
- Respects prefers-reduced-motion: drops stay put and no new ones arrive, no lightning, lights glow without twinkling; drawing on the fog still works and it mists back over, then the animation loop rests until the next touch.
- Lightning is a gentle brightening, two soft pulses at most, well under flash-safety limits.

## Files
- rain-window.js: the component (its scene engine also runs in Node with @napi-rs/canvas)
- preview.js: renders the demo video with that same drawing code (@napi-rs/canvas + ffmpeg)
- rain-window-demo.mp4 / rain-window-demo.gif: 18-second demo (drizzle, rain, a heart drawn on the fog, storm)
- poster.jpg: still frame
- index.html: playground with weather buttons, fog on or off, lightning and a few box shapes
