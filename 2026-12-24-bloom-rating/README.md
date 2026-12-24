# Bloom — a rating made of flowers

A star rating without the stars. Buds stretch up and open one after another as you rate, each with a small smile; they lean when your pointer brushes past, a full score sends a wave of pollen along the row, and taking a point back makes a flower fold up and drop two petals. Live SVG with spring physics in one dependency-free web component (`bloom-rating.js`, ~26 KB unminified).

Catalogue: UI component, rating input · SVG, springs, particles · butter, coral, pink, violet, leaf green

## Embed
```html
<script src="bloom-rating.js"></script>
<bloom-rating value="3" label="Rate your stay" style="width:240px;height:88px"></bloom-rating>
```
The background is transparent and it stays centred in any box. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## States and inputs
- hover: the flowers you are pointing at wake up halfway, so you see what a tap would give
- tap or click a flower: rate; with `clearable`, tapping the current value again clears it
- drag across the row: the rating follows your finger
- keyboard: arrow keys, Home, End and the number keys
- `readonly` shows a score without taking input, `disabled` greys it out

## API
- Attributes: `value`, `max` (3 to 10, default 5), `label` (what screen readers announce), `clearable`, `readonly`, `disabled`, `color` (one petal colour for all, as hex).
- Properties: `el.value`, `el.max`.
- Method: `el.celebrate()` plays the pollen wave (it plays by itself on a full score).
- Events: `input` while dragging and `change` when a rating is chosen (both `detail.value`), not when you set it in code.
- CSS: `--bloom-focus-ring`.

## Good to know
- It is a real slider for assistive tech: `role="slider"`, "3 out of 5", keyboard focus with a visible ring.
- A value set before it is shown starts in bloom; after that, changes animate.
- Vertical swipes that start on it still scroll the page.
- Pauses off screen or in a background tab and stops when removed from the page.
- Respects prefers-reduced-motion: flowers open plainly, with no breeze, bounce, blinking or particles, and it rests once settled.

## Files
- bloom-rating.js: the component (its scene engine also runs in Node and returns SVG markup)
- preview.js: renders the demo video from that same SVG (@napi-rs/canvas + ffmpeg)
- bloom-rating-demo.mp4 / bloom-rating-demo.gif: 15-second demo
- poster.png: still frame
- index.html: playground with sizes, colours, a read-only and a disabled rating, and an event log
