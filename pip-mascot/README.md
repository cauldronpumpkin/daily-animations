# Pip — interactive mascot (sample 2)

A drop-in, dependency-free web component (`pip-mascot.js`, ~20 KB unminified) with a small state machine,
in the spirit of a Rive character.

Catalogue: mascot, interactive · canvas web component, springs · peach, cream, leaf green

## Embed
```html
<script src="pip-mascot.js"></script>
<pip-mascot theme="peach" sleep-after="8" style="width:200px;height:200px"></pip-mascot>
```
Works in plain HTML, React/Vue/Svelte (it's a custom element), and in mobile apps through a WebView.

## States and inputs
- idle: breathing, blinking, glancing around, leaf sprout sways on a spring
- curious: pointer nearby, eyes and body follow it
- happy: pointer on Pip, squinty smile, waves
- jump: on tap, squash and stretch, hearts and sparkles
- sleepy: no input for `sleep-after` seconds (0 = never), Zs float up; any input wakes it, surprised

Attributes: `theme` (peach, mint, lilac, sky), `sleep-after`, `track="window"` to follow the pointer page-wide.
Methods: `jump()`, `sleep()`, `wake()`, `lookAt(x, y)` with x, y from -1 to 1.
Events: `statechange` (detail.state), `tap`. Respects prefers-reduced-motion (smaller jumps, fewer particles).

## Files
- pip-mascot.js: the component (its engine also runs in Node)
- preview.js: renders the scripted demo video with @napi-rs/canvas + ffmpeg
- pip-demo.mp4 / pip-demo.gif: 18-second demo
- index.html: playground page
