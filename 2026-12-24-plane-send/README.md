# Paper plane — a send button that flies your message out

Press Send and the button curls up into a small spinning globe while its paper plane takes off and circles it. When your app says it went through, the plane shoots off and the button opens again as a green "Sent" with a check drawn in; if it failed, the plane tumbles home and the button shakes and offers "Try again". Live SVG with spring physics in one dependency-free web component (`plane-send.js`, ~29 KB unminified).

Catalogue: UI component, button with states · SVG, springs, 3D orbit · cobalt blue, white, emerald

## Embed
```html
<script src="plane-send.js"></script>
<plane-send label="Send" sent-label="Sent" error-label="Try again" style="height:64px"></plane-send>
```
Set a height and the width follows from your longest label, in your page's own font, so the button has room to open (a short label next to a long one leaves some space at the sides). Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

Hand it the promise it should wait for:
```js
button.addEventListener('send', e => e.detail.wait(postMessage())); // resolves = sent, rejects = error; with fetch, check r.ok first
```

## States
- idle: ready; the plane perks up under the pointer
- sending: the globe turns and the plane flies around it, in front and behind, leaving a dotted trail
- sent: the plane leaves, the check draws itself; after 2.6 seconds a plane glides back in and it is ready again
- error: the plane tumbles back, the button shakes; a tap tries again

## API
- Attributes: `state` (idle, sending, sent, error), `label`, `sending-label`, `sent-label`, `error-label`, `reset-after` (ms, 0 = stay on "Sent"), `disabled`.
- Property: `el.state`. Methods: `el.send()`, `el.sent()`, `el.fail()`, `el.reset()`.
- Events: `send` on a tap (`detail.wait(promise)`), `statechange` (`detail.state`).
- CSS: `--plane-color`, `--plane-sent-color`, `--plane-error-color`, `--plane-text`, `--plane-focus-ring`.

## Good to know
- A very fast answer waits until the plane has gone around once, so the button never flickers; once the answer is in, the plane hurries to finish its lap.
- If the button is off screen when the answer comes, it changes at once.
- Taps while it is sending or showing "Sent" are ignored, so nothing goes out twice.
- A real button for assistive tech: `role="button"`, Enter and Space, `aria-busy`, and the outcome is spoken (through one shared, invisible status element it adds to the page). With `label=""` it becomes a round icon button; give it an `aria-label` then.
- Rests when nothing moves; pauses off screen or in a background tab.
- Respects prefers-reduced-motion: no flight or globe, only a plain change of width, label and colour.

## Files
- plane-send.js: the component (its scene engine also runs in Node and returns SVG markup)
- preview.js: renders the demo video from that same SVG (@napi-rs/canvas + ffmpeg)
- plane-send-demo.mp4 / plane-send-demo.gif: 15-second demo (sent, then an error and a retry)
- poster.png: still frame
- index.html: playground where you choose how the app answers
