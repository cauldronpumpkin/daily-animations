# Lantern Lake — living lakeside scene in SVG

A quiet lake at dusk, night or dawn, with a rowboat and its lantern, a lit cabin, fireflies, drifting clouds, stars and shimmering reflections, all drawn as live SVG in one dependency-free web component (`lantern-lake.js`, ~22 KB unminified).

Catalogue: scenery, interactive · SVG, particles, parallax · dusk plum, apricot, moonlit navy

## Embed
```html
<script src="lantern-lake.js"></script>
<lantern-lake time="dusk" style="width:100%;height:260px"></lantern-lake>
```
The scene lays itself out for the shape of its box: the shores stay anchored to the left and right edges, the cabin and trees stay on the hillside, and the horizon stays in view, so it works as a wide header, a square card, an empty state or a full phone screen. It stays sharp at any size because it is vector. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## States and inputs
- dusk: setting sun, rose and apricot sky, warm water
- night: moon high with a glow, twinkling stars, fireflies, the cabin window and the boat's lantern lit
- dawn: rising sun on the left, pale peach sky, lamps fading out
- the three blend smoothly into each other; `cycle="20"` moves through them on its own, 20 seconds each
- tap the water: a ripple spreads and the boat rocks if it's close
- tap the sky at night: a shooting star
- pointer: gentle parallax across sky, hills, shore and boat; fireflies drift toward the pointer
- idle: clouds drift, the boat bobs and wanders, the odd ripple appears on the water

## API
- Attributes: `time` (dusk, night, dawn), `cycle` (seconds per time of day, 0 = stay), `interactive="false"` to ignore pointer and taps.
- Properties: `el.time`.
- Methods: `el.ripple(x, y)` and `el.shootingStar(x, y)`, with x and y from 0 to 1 across the box (both optional).
- Events: `timechange` (`detail.time`), `tap` (`detail.x`, `detail.y` from 0 to 1, `detail.target` = water, sky or land).

Tie it to your app's clock, for example:
```js
const h = new Date().getHours();
lake.time = h >= 20 || h < 5 ? 'night' : h < 12 ? 'dawn' : 'dusk';
```

## Good to know
- Builds its SVG once for the box's shape (and again only if the shape changes), then only updates the attributes that change each frame.
- Pauses when off screen or in a background tab, and stops its loop when removed from the page.
- Respects prefers-reduced-motion: no twinkling, drifting, bobbing or idle ripples; taps still answer, softly; it rests once nothing is changing.

## Files
- lantern-lake.js: the component (its scene engine also runs in Node and returns SVG markup)
- preview.js: renders the demo video from that same SVG (@napi-rs/canvas + ffmpeg)
- lantern-lake-demo.mp4 / lantern-lake-demo.gif: 16-second demo (dusk, pointer, taps, night, shooting star, dawn)
- poster.png: still frame
- index.html: playground with time buttons, auto cycle, ripples, shooting stars and a few box shapes (wide, phone, square)
