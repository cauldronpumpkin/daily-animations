# Silk Ribbons — abstract ribbons that drift and twist

Soft silk ribbons drift across the box, twisting to show their two faces and catching a sliding highlight. Move through them and they part around the pointer; tap and a gust sends a wave down every ribbon. The motion loops seamlessly every 12 seconds. Canvas 2D in one dependency-free web component (`silk-ribbons.js`, ~20 KB unminified).

Catalogue: abstract art, interactive · canvas 2D, generative ribbons, seamless loop · ink black, vermilion, cream, gold

## Embed
```html
<script src="silk-ribbons.js"></script>
<silk-ribbons theme="ink" style="width:100%;height:360px"></silk-ribbons>
```
It fills its box at any shape: the ribbons run along the long diagonal, steeper in tall boxes, so a wide hero, a square card and a phone splash screen all look composed. A calm background for a login, onboarding or music-player screen. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## Themes and inputs
- ink: vermilion, cream, gold and smoke on near-black (default)
- paper: navy, coral and sand on warm off-white, for light interfaces
- aurora: teal, violet and green on deep navy
- switching theme cross-fades the colours
- pointer: ribbons part smoothly around it
- tap: a gust ripples outward along the ribbons from where you tapped
- idle: the seamless 12-second drift

## API
- Attributes: `theme` (ink, paper, aurora), `ribbons` (3 to 12, default 7), `speed` (0 to 4, default 1; 0 = still, and it stops drawing until something changes), `interactive="false"` to ignore pointer and taps.
- Property: `el.theme`.
- Method: `el.gust(x, y)` with x and y from 0 to 1 across the box.
- Events: `gust` (`detail.x`, `detail.y`, 0 to 1 across the box), fired for taps and for `el.gust()`.

Follow the system theme, for example:
```js
const dark = matchMedia('(prefers-color-scheme: dark)');
ribbons.theme = dark.matches ? 'ink' : 'paper';
```

## Good to know
- Every motion is a whole-number harmonic of the 12-second period, so recordings and long sessions never show a seam.
- A fine film grain is laid over the top for a printed finish; the pixel budget is capped so large boxes stay smooth.
- Pauses when off screen or in a background tab, and stops its loop when removed from the page.
- Respects prefers-reduced-motion: a still composition that ignores the pointer and only moves for a moment, softly, when tapped.
- Each ribbon is drawn as a few smooth shaded outlines rather than many small pieces, so there are no hairline seams, and ribbons keep a fixed stacking order, so none jumps in front of another.

## Files
- silk-ribbons.js: the component (its scene engine also runs in Node with @napi-rs/canvas)
- preview.js: renders the demo video, or one seamless loop with `--loop` (@napi-rs/canvas + ffmpeg)
- silk-ribbons-demo.mp4 / silk-ribbons-demo.gif: 18-second demo (pointer pass, gusts, the three themes)
- poster.jpg: still frame
- index.html: playground with themes, ribbon count, speed, gusts and a few box shapes
