# Orbit — loader that turns into a check or a cross

A loader made of 44 particles. While loading, a comet orbits with a tail that stretches and shrinks; give it a progress value and the particles spread along a ring that fills; on success the swarm draws itself into a check mark with a soft burst, and on error it folds into a cross and gives a small shake. Canvas 2D in one dependency-free web component (`orbit-loader.js`, ~21 KB unminified).

Catalogue: loader, interactive states · canvas 2D, particles, springs · violet, mint, coral

## Embed
```html
<script src="orbit-loader.js"></script>
<orbit-loader state="loading" style="width:64px;height:64px"></orbit-loader>
```
The background is transparent, so it sits on light and dark surfaces, and it stays centred and round in a box of any shape. Set your brand colour with `color` (or the CSS variable `--orbit-color`). It works from a 24-pixel button spinner up to a full-screen splash. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## States
- loading: a comet orbits; its head races ahead to stretch the tail, then the tail catches up (the classic spinner rhythm)
- loading with `progress` (0 to 1): the particles spread along a ring that fills clockwise from the top, with a faint track behind
- success: the particles leave one after another and draw a check mark, with a burst ring
- error: the particles fold into a cross, which shakes once
- idle: a quiet ring that breathes
- every change is a smooth flight from wherever the particles are (the old shape keeps moving until each particle leaves), so states can change at any moment

## API
- Attributes: `state` (loading, success, error, idle), `progress` (0 to 1; leave out for indeterminate), `color`, `success-color`, `error-color` (hex or rgb). Without `color`, the CSS variable `--orbit-color` is used, then violet.
- Properties: `el.state`, `el.progress`.
- Methods: `el.success()`, `el.error()`, `el.reset()` (back to indeterminate loading).
- Events: `statechange` (`detail.state`).

For example, around an upload:
```js
loader.progress = 0;
upload.onprogress = e => (loader.progress = e.loaded / e.total);
upload.onload = () => loader.success();
upload.onerror = () => loader.error();
```

## Good to know
- It reports itself to screen readers as a progress bar (`aria-busy`, `aria-valuenow` while determinate, and a label of Loading, Done, Failed or Waiting).
- Draws at the screen's pixel density, pauses off screen or in a background tab, stops its loop when removed from the page, and rests once a check or cross has settled.
- Respects prefers-reduced-motion: a calmer, slower orbit with no wobble, streaks, burst or shake; shapes snap into place gently.

## Files
- orbit-loader.js: the component (its scene engine also runs in Node with @napi-rs/canvas)
- preview.js: renders the demo video with that same drawing code (@napi-rs/canvas + ffmpeg)
- orbit-loader-demo.mp4 / orbit-loader-demo.gif: 18-second demo (loading, progress, success, error, idle, on dark and light)
- poster.png: still frame
- index.html: playground with every state, a progress slider, colours and sizes
