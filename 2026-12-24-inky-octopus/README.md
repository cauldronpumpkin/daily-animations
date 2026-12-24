# Inky — a shy octopus that changes colour with its mood

Inky floats on eight soft arms that trail and curl as it moves. Its eyes follow you and an arm reaches out when you come close; stroke its head and it beams and waves; poke it and it goes pale, squirts ink and jets away; leave it alone and it curls up and sleeps. Canvas 2D in one dependency-free web component (`inky-octopus.js`, ~31 KB unminified).

Catalogue: character, interactive states · canvas 2D, springs, follow-through arms · coral, lavender, tangerine, plum

## Embed
```html
<script src="inky-octopus.js"></script>
<inky-octopus style="width:320px;height:320px"></inky-octopus>
```
The background is transparent, so it sits on any colour, and it stays centred in a box of any shape. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## Moods
- idle (coral): bobbing, looking around, blinking, a bubble now and then
- curious (pink): the pointer or a finger is near; it looks, leans and reaches out an arm
- happy (tangerine): stroke its head; closed smiling eyes, blushing, two arms waving
- startled (pale lavender): a tap or click; wide eyes, a cloud of ink and a jump
- asleep (plum): after 14 seconds alone; it sinks and rolls up its arms
- colour washes over the head first and then arm by arm

## API
- Attributes: `mood` ("idle", "happy" or "asleep" holds that mood), `sleep-after` (seconds, 0 = never), `color` (resting colour as hex, the other moods follow from it), `decorative` (ignores input and is hidden from screen readers).
- Property: `el.mood` (what it is doing now).
- Methods: `el.poke()`, and while no mood is held `el.pet()`, `el.sleep()`, `el.wake()`.
- Event: `moodchange` (`detail.mood`).

## Good to know
- It looks at the pointer anywhere on the page, but only touches on Inky itself count as a poke or a stroke.
- It can be focused and poked with Enter or Space, unless it is `decorative`. Focus ring colour: `--inky-focus-ring`.
- Vertical swipes still scroll the page.
- Draws at the screen's pixel density, pauses off screen or in a background tab, and stops when removed from the page.
- Respects prefers-reduced-motion: it keeps still, moods change by face and colour only (plus a small puff of ink when poked), and nothing runs while it rests.

## Files
- inky-octopus.js: the component (its scene engine also runs in Node with @napi-rs/canvas)
- preview.js: renders the demo video with that same drawing code (@napi-rs/canvas + ffmpeg)
- inky-octopus-demo.mp4 / inky-octopus-demo.gif: 20-second demo of every mood
- poster.png: still frame
- index.html: playground with every mood, other colours and sizes
