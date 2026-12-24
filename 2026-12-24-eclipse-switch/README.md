# Eclipse — theme switch where the sun becomes the moon

A light and dark mode switch. Flip it and the sun rolls across, stretching like jelly as it goes, while the moon slides over it like an eclipse; the track glows dusky on the way through, the clouds drift off and the stars come out one by one. You can drag the knob too. Live SVG with spring physics in one dependency-free web component (`eclipse-switch.js`, ~19 KB unminified).

Catalogue: UI touch, toggle · SVG, springs, drag · sky blue, sun yellow, midnight navy

## Embed
```html
<script src="eclipse-switch.js"></script>
<eclipse-switch label="Dark mode" style="width:96px;height:44px"></eclipse-switch>
```
It keeps its pill shape and stays centred in any box, and it is vector, so it stays sharp from a 48-pixel settings row to a big hero control. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## States and inputs
- off (light): the sun on the left, slowly turning, clouds drifting
- on (dark): the moon on the right with its craters, stars twinkling
- click, tap, Space or Enter: switch, with a springy roll, a squash on press and a little squash against the end of the track
- drag: the knob follows your finger and the colours blend with it; let go past the middle (or flick) to switch, or before it to spring back

## API
- Attributes: `checked` (present = on, the dark side), `disabled`, `label` (what screen readers announce, default "Dark mode").
- Property: `el.checked`.
- Method: `el.toggle()`.
- Events: `change` (`detail.checked`), fired when the person switches it (including `el.click()`), not when you set it in code.
- CSS: `--eclipse-focus-ring` sets the focus ring colour (default `#2F7FD1`).

Wire it to your theme, for example:
```js
sw.checked = matchMedia('(prefers-color-scheme: dark)').matches;
sw.addEventListener('change', e => document.documentElement.classList.toggle('dark', e.detail.checked));
```

## Good to know
- It is a real switch for assistive tech: `role="switch"`, `aria-checked`, a label, keyboard focus with a visible focus ring drawn around the pill (so it fits in any box), and `disabled` support (not focusable, ignores input).
- Setting `checked` before the switch has been shown (attribute or property) puts it straight in place; after that, changes animate.
- Vertical swipes that start on the switch still scroll the page (`touch-action: pan-y`); the whole element box is the hit area, so size it to the pill.
- Builds its SVG once and then only updates the attributes that change each frame; its loop only runs while something moves (twinkling stars and drifting clouds keep it gently running unless reduced motion is on).
- Pauses when off screen or in a background tab, and stops its loop when removed from the page.
- Respects prefers-reduced-motion: a quick, plain slide with no stretch or overshoot, no twinkling or drifting; it rests once settled.

## Files
- eclipse-switch.js: the component (its scene engine also runs in Node and returns SVG markup)
- preview.js: renders the demo video from that same SVG (@napi-rs/canvas + ffmpeg)
- eclipse-switch-demo.mp4 / eclipse-switch-demo.gif: 14-second demo (taps, a drag that springs back, the page theme following along)
- poster.png: still frame
- index.html: playground that switches the page theme, with sizes, a disabled switch and an event log
