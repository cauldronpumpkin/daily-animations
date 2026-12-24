# Dominoes — a loading ring that keeps toppling

A push runs round a ring of dominoes: each one tips the next, they light up as they fall, and behind the wave they stand up again, forever. Give it a progress value and they fall one by one instead; at the end they all jump up in green. Real 3D boxes on a 2D canvas in a dependency-free web component (`domino-loader.js`, ~26 KB unminified).

Catalogue: loader with progress · canvas, 3D boxes, exact contacts · ivory, coral, amber, violet

## Embed
```html
<script src="domino-loader.js"></script>
<domino-loader style="width:160px;height:160px"></domino-loader>
```
Any size from about 40 px up; small ones use fewer, chunkier dominoes. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## States
- loading: the endless wave, or, with `progress`, as many fallen dominoes as work done
- done: everyone stands up, turns green and hops once around, then rests

## Touch
- Drag to turn the ring (with a mouse, up and down tips the view too)
- Tap and the dominoes hop, in a ripple from where you tapped

## API
- Attributes: `progress` (0 to 1; leave it out for the endless loop), `state` (loading, done), `colors` (comma list, spread around the ring), `base` (standing dominoes), `done-color`, `count` (10 to 30), `speed`, `label` and `done-label` (for screen readers), `still` (no dragging or tapping).
- Properties: `el.progress`, `el.state`. Methods: `el.done()`, `el.restart()` (a progress value goes back to 0), `el.hop()`.
- Event: `done` when the finishing dance has ended, a good moment to take the loader away.

## Good to know
- Every lean is worked out from the domino in front, so they rest on each other the way real ones do.
- Progress moves in whole dominoes, and a big jump in the value still topples them one after another.
- `role="progressbar"` with the value for assistive tech.
- Transparent background with a soft shadow, so it sits on light and dark pages.
- Rests completely when done, or while a progress value does not change; pauses off screen.
- Respects prefers-reduced-motion: the dominoes stand still and only the colour moves around.

## Files
- domino-loader.js: the component (its scene engine also runs in Node)
- preview.js: renders the demo video from that same engine (@napi-rs/canvas + ffmpeg)
- domino-loader-demo.mp4 / domino-loader-demo.gif: 16-second demo
- poster.png: still frame
- index.html: playground
