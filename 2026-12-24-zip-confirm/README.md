# Zipper — a slide-to-confirm you unzip

A slider for the taps that matter: pull the zipper across a jacket and the teeth part, the cloth peels back with the letters stitched on it, and the bright lining says it is done. Let go halfway and it zips itself shut again. One canvas with spring physics in a dependency-free web component (`zip-confirm.js`, ~34 KB unminified).

Catalogue: UI component, slider button with states · canvas, springs, bending cloth · olive, signal orange, brass

## Embed
```html
<script src="zip-confirm.js"></script>
<zip-confirm label="Slide to pay" done-label="Paid" style="width:320px;height:88px"></zip-confirm>
```
Give it any width; the zip gets longer, not bigger. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

It can wait for your app:
```js
slider.addEventListener('confirm', e => e.detail.wait(pay())); // resolves = done, rejects = zips shut and says "Try again"
```
Call `wait` right away inside the handler. An `async` handler has to pass its promise on too: without `wait`, the slider says done at once. With `fetch`, check `r.ok` first, because a failed response still resolves. If you would rather answer later yourself, call `e.preventDefault()` in the handler and then `el.done()` or `el.fail()`.

## States
- idle: closed; every few seconds the puller gives a small tug to show what to pull
- confirming: open, waiting for your promise ("One moment…")
- done: the check draws itself and a glint runs along the teeth
- error: it zips shut, gives a shake and shows the error label; pulling again tries again

## API
- Attributes: `label`, `busy-label`, `done-label`, `error-label`, `fabric`, `lining`, `metal` (any CSS colour), `reset-after` (ms until it closes again, default 0 = stays open), `hint="off"`, `disabled`.
- Properties: `el.state` (read only), `el.disabled`. Methods: `el.confirm()`, `el.done()`, `el.fail()`, `el.reset()`.
- Events: `confirm` when it is fully open (`detail.wait(promise)`), `statechange` (`detail.state`).
- CSS: `--zip-focus-ring`; the font is inherited.

## Good to know
- Only the puller can be dragged, and a tap on the cloth just makes it tug. A quick flick past the middle finishes by itself; pulling back, a cancelled touch or a mouse button released elsewhere never counts.
- If your handler throws before it calls `wait`, it shows the error state, not "done".
- Keyboard and screen readers get a normal button: Enter or Space unzips it, and the outcome is spoken.
- Text colours adapt to the cloth and lining you choose.
- Nothing is drawn while it rests; it pauses off screen or in a background tab.
- Respects prefers-reduced-motion: it follows your finger, but nothing swings, flutters or hints.

## Files
- zip-confirm.js: the component (its scene engine also runs in Node)
- preview.js: renders the demo video from that same engine (@napi-rs/canvas + ffmpeg)
- zip-confirm-demo.mp4 / zip-confirm-demo.gif: 15-second demo
- poster.png: still frame
- index.html: playground
