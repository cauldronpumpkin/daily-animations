# Tidal Orb — liquid shader orb for voice and AI states

A glossy, swirling liquid orb that listens, thinks and speaks, drawn by a WebGL shader in one dependency-free web component (`tidal-orb.js`, ~20 KB unminified).

Catalogue: abstract art, interactive · WebGL shader (GLSL), canvas 2D fallback · lagoon teal, mint, coral

## Embed
```html
<script src="tidal-orb.js"></script>
<tidal-orb state="idle" palette="lagoon" style="width:220px;height:220px"></tidal-orb>
```
It fills whatever box you give it (any width and height; the orb stays round and centred) and draws on a transparent background, so it sits on light or dark screens. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## States and inputs
- idle: slow swirl and gentle breathing
- listen: the surface ripples and glows with `level` (0 to 1, for example microphone volume); a soft built-in level runs if you don't set one
- think: faster inward swirl with travelling bands, and the orb tightens
- speak: rhythmic swells and a wobbling edge that follow `level`, or a built-in speech rhythm
- tap or click: a ripple spreads from the touch point with a short bloom (also `el.bloom()`)
- pointer: the orb leans toward the pointer and its highlight follows it

States blend into each other smoothly, so you can switch them as often as your app needs.

## API
- Attributes: `state` (idle, listen, think, speak), `palette` (lagoon, ember, dusk, moss), `colors="#deep,#mid,#light,#accent"` to use your own four colours, `level="0..1"`, `interactive="false"` to ignore pointer and taps.
- Properties: `el.state`, `el.level` (a number, or `null` for the built-in rhythm), `el.palette`, `el.colors`.
- Methods: `el.bloom(x, y)` with x, y from -1 to 1 inside the orb (default centre).
- Events: `statechange` (`detail.state`), `tap` (`detail.x`, `detail.y`).

Driving it from a microphone:
```js
const an = audioCtx.createAnalyser(); source.connect(an);
const buf = new Float32Array(an.fftSize);
(function tick() { an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v;
  orb.level = Math.min(1, Math.sqrt(s / buf.length) * 6); requestAnimationFrame(tick); })();
```

## Good to know
- Uses WebGL 1 (works on practically every phone and browser); falls back to canvas 2D gradients where WebGL is unavailable.
- Pauses when off screen or in a background tab, and stops its loop when removed from the page.
- Respects prefers-reduced-motion: no breathing or pulses, the flow runs at a fraction of the speed, and the orb rests once it settles.
- Pixel ratio is capped at 2 and very large boxes are rendered at a lower resolution to keep the shader cheap.

## Files
- tidal-orb.js: the component (its state engine also runs in Node)
- preview.js: renders the demo video on the CPU with a line-for-line port of the shader (@napi-rs/canvas + ffmpeg)
- tidal-orb-demo.mp4 / tidal-orb-demo.gif: 14-second demo (idle, pointer, listen, think, speak, tap)
- poster.png: still frame
- index.html: playground with states, palettes, a level slider and an optional microphone input
