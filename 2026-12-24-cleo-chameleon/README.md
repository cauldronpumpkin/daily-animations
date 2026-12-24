# Cleo — a chameleon that becomes what it eats

Tap anywhere and a coloured bug flies in. Both turret eyes lock on, Cleo leans back and holds its breath, the tongue shoots out, and the bug's colour washes over it from nose to curly tail. Left alone, its eyes wander in two directions at once. One canvas in a dependency-free web component (`cleo-chameleon.js`, ~39 KB unminified).

Catalogue: character, interactive · canvas, springs, spreading colour · leaf green, coral, amber, sky, violet

## Embed
```html
<script src="cleo-chameleon.js"></script>
<cleo-chameleon style="width:300px;height:300px"></cleo-chameleon>
```
Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView. The background is transparent.

## Moods
- idle: slow rocking, wandering eyes, a blink one eye at a time; the eyes follow the pointer
- hunting: both eyes on the bug, head up, tail loose, then the shot
- happy: a swallow, a bounce, smiling eyes and a new colour

## API
- Attributes: `color` (change it and the new colour washes over the body, so it can match your theme), `bugs` ("auto": one also drops by now and then; "tap": only when fed; "off"), `menu` (comma list of bug colours), `decorative`.
- Properties: `el.color`, `el.mood` (read only). Methods: `el.feed(color, x, y)` (all optional; x and y from 0 to 1), `el.blink()`.
- Events: `catch` (`detail.color`), `moodchange` (`detail.mood`).
- CSS: `--cleo-focus-ring`.

## Good to know
- A bug placed out of reach flies to where the tongue can get it, so every tap ends in a meal. Up to five wait their turn.
- Enter or Space feeds it from the keyboard.
- Pauses off screen or in a background tab.
- Respects prefers-reduced-motion: no bugs and no tongue, a tap simply changes the colour.

## Files
- cleo-chameleon.js: the component (its scene engine also runs in Node)
- preview.js: renders the demo video from that same engine (@napi-rs/canvas + ffmpeg)
- cleo-chameleon-demo.mp4 / cleo-chameleon-demo.gif: 18-second demo
- poster.png: still frame
- index.html: playground
