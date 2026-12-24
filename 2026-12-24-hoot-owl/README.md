# Hoot — little owl character on a branch

A small owl that watches your pointer, hoots when tapped, flaps and hops on a double tap, and dozes off when left alone, peeking with one eye if you come close. Live SVG with spring physics in one dependency-free web component (`hoot-owl.js`, ~26 KB unminified).

Catalogue: character, interactive · SVG, springs · slate blue, cream, amber

## Embed
```html
<script src="hoot-owl.js"></script>
<hoot-owl theme="slate" style="width:240px;height:240px"></hoot-owl>
```
The background is transparent and the owl stays centred and whole in a box of any shape, so it works as an avatar, an empty state, a loading companion or a corner mascot. It is vector, so it stays sharp at any size. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## States
- idle: breathing, blinking (sometimes twice), glancing around now and then
- watch: head tilts and eyes follow the pointer
- hoot: tap the owl; beak opens twice ("hoo-hoo"), feathers puff, sound rings ripple out either side of the head
- flap: double tap or `el.flap()`; wings beat, a small hop, the branch bends, a couple of feathers drift down
- doze: after `doze-after` seconds with no input; eyes close and the head droops; bring the pointer near and one eye peeks open towards it; tap to wake it with a start

## API
- Attributes: `theme` (slate, snowy, ember), `doze-after` (seconds, default 10, 0 = never), `track="window"` to follow the pointer anywhere on the page, `interactive="false"` to ignore pointer and taps.
- Methods: `el.hoot()`, `el.flap()`, `el.doze()`, `el.wake()`, `el.lookAt(x, y)` with x and y from -1 to 1.
- Property: `el.state`.
- Events: `statechange` (`detail.state`), `tap`.

For example, hoot when a message arrives:
```js
chat.addEventListener('message', () => owl.hoot());
```

## Good to know
- Themes: slate and ember sit well on light or dark surfaces; snowy is pale, so it suits dark or coloured ones.
- Changing `theme` on a live owl keeps its pose and state.
- Builds its SVG once and then only updates the attributes that change each frame.
- Pauses when off screen or in a background tab, and stops its loop when removed from the page.
- Respects prefers-reduced-motion: no breathing, swaying or glancing; taps still answer, gently; it rests once nothing is changing.

## Files
- hoot-owl.js: the component (its scene engine also runs in Node and returns SVG markup)
- preview.js: renders the demo video from that same SVG (@napi-rs/canvas + ffmpeg)
- hoot-owl-demo.mp4 / hoot-owl-demo.gif: 18-second demo (idle, watch, hoot, flap, doze, peek, wake)
- poster.png: still frame
- index.html: playground with themes, actions, a doze timer and a few box shapes
