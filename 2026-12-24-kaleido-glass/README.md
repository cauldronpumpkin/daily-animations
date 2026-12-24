# Kaleidoscope — tumbling glass you can turn

Cut gems, beads and slivers of coloured glass float in a slowly turning cell, and two mirrors fold them into a pattern that never comes back the same. Drag around it to turn the tube, flick to keep it spinning, tap to make the glass jump. One canvas and a tiny physics cell in a dependency-free web component (`kaleido-glass.js`, ~27 KB unminified).

Catalogue: abstract, generative · canvas, mirrored slices, small physics · ruby, sapphire, emerald, amber, amethyst

## Embed
```html
<script src="kaleido-glass.js"></script>
<kaleido-glass style="width:320px;height:320px"></kaleido-glass>
```
Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView. Outside the brass rim the background is transparent.

## Touch
- Drag around the middle to turn it; let go with a flick and it keeps spinning (on a phone, start sideways: an up or down swipe still scrolls the page)
- Tap for a knock: the glass jumps and falls into a new pattern
- Arrow keys turn it, Enter or Space knocks

## API
- Attributes: `palette` (jewel, sea, citrus, orchid; pieces change colour one after another), `colors` (your own comma list), `folds` (3 to 12 arms), `turn` (speed from -4 to 4, negative the other way, 0 stands still), `backdrop` (the light behind the glass), `seed` (a number, for the same arrangement every time), `decorative`.
- Properties: `el.palette`, `el.folds`. Methods: `el.knock(strength)`, `el.spin(turns)` (up to 4 at a time).
- Event: `knock`.
- CSS: `--kaleido-focus-ring`.

## Good to know
- Every one starts with its own arrangement.
- Only one slice is painted per frame and then mirrored, so more folds cost next to nothing.
- With `turn="0"` it comes to rest and nothing is drawn until you touch it.
- Pauses off screen or in a background tab.
- Respects prefers-reduced-motion: it only moves while you turn it, and when you let go or tap it goes straight to where the glass lies still.

## Files
- kaleido-glass.js: the component (its scene engine also runs in Node)
- preview.js: renders the demo video from that same engine (@napi-rs/canvas + ffmpeg)
- kaleido-glass-demo.mp4 / kaleido-glass-demo.gif: 18-second demo
- poster.png: still frame
- index.html: playground
