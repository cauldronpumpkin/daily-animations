# Snow globe — a village you can shake

A cottage, a snowman and a few firs under glass. Grab the globe and shake it: the water sloshes, the snow swirls up, hangs in the light of the windows and settles again on the roof and the ground. Tap the cottage and its lights go out. One canvas in a dependency-free web component (`snow-globe.js`, ~35 KB unminified).

Catalogue: scenery in a globe, interactive · canvas, particles in moving water · midnight blue, snow, lamp yellow, walnut, brass

## Embed
```html
<script src="snow-globe.js"></script>
<snow-globe tag="Winter" style="width:320px;height:320px"></snow-globe>
```
Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView. The background is transparent.

## Touch
- Drag to swing and shake it; the harder you shake, the more snow goes up
- Tap for a quick shake
- Tap the cottage, or press L, to switch its lights

## API
- Attributes: `time` ("night" or "day", changes softly: the moon goes down, the sun comes up), `flakes` (60 to 700, default 320), `lights="off"`, `tag` (a few words on the base), `decorative`.
- Properties: `el.time`, `el.lights`. Methods: `el.shake(strength)`, `el.tilt(x, y)`.
- Events: `shake` each time it is shaken, `settled` when it has all come down.
- CSS: `--globe-focus-ring`.

Let a phone's motion sensor move the snow (on iOS, ask with `DeviceMotionEvent.requestPermission()` from a tap first):
```js
const ios = typeof DeviceMotionEvent !== 'undefined' && 'requestPermission' in DeviceMotionEvent, k = ios ? -1 : 1; // iOS reports the opposite sign
addEventListener('devicemotion', e => { const g = e.accelerationIncludingGravity; if (g && g.x != null) globe.tilt(-k * g.x / 9.8, k * g.y / 9.8); });
```

## Good to know
- It arrives with a small shake, so there is snow in the air from the start.
- Enter or Space shakes it from the keyboard.
- Once the snow is down it draws fewer pictures a second, for the stars and the smoke; by day with the lights off it rests. Pauses off screen or in a background tab.
- Respects prefers-reduced-motion: the globe stands still and a tap lets a little snow fall gently.

## Files
- snow-globe.js: the component (its scene engine also runs in Node)
- preview.js: renders the demo video from that same engine (@napi-rs/canvas + ffmpeg)
- snow-globe-demo.mp4 / snow-globe-demo.gif: 20-second demo
- poster.png: still frame
- index.html: playground
