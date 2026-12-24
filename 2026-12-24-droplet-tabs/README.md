# Droplet — a tab bar with a liquid edge

A bottom navigation bar whose top edge is water. The active tab floats in it as a glossy ball; pick another and the ball dives, swims under the surface with a swell above it, and pops up with a splash that ripples along the bar. You can drag the ball too. Live SVG with a small water simulation in one dependency-free web component (`droplet-tabs.js`, ~29 KB unminified).

Catalogue: UI component, tab bar · SVG, water simulation, springs · midnight plum, coral, honey

## Embed
```html
<script src="droplet-tabs.js"></script>
<droplet-tabs items="home:Home, search:Search, heart:Saved, user:You" active="0" style="width:100%;height:90px"></droplet-tabs>
```
It fills the width it is given; about 90 pixels is its natural height, and the top third of that is room for the ball and the splash. Works in plain HTML, React, Vue or Svelte (it's a custom element), and in iOS or Android apps through a WebView.

## States and inputs
- resting: the ball floats in a hollow in the bar with its icon on it and its label below
- tap a tab, or arrow keys, Home and End: dive, swim, splash
- drag: the ball swims after your finger; let go and it comes up at the nearest tab
- you can change your mind halfway: it turns around under water

## API
- Attributes: `items` ("icon:Label, …", 2 to 6), `active`, `badge` (tabs with a dot, counted from 0 like `active`, for example "2,3"), `label` (name of the whole bar for screen readers).
- Built-in icons: home, search, heart, bell, user, plus, chat, calendar, bag, play, star, settings. For your own: `el.items = [{ icon: 'M4 12h16…', label: 'Mine' }, …]` with 24 × 24 stroke path data.
- Properties: `el.active`, `el.items`. Method: `el.select(i)`.
- Event: `change` (`detail.index`, `detail.label`) when the person picks a tab, not when you set it in code.
- CSS: `--droplet-color`, `--droplet-bar`, `--droplet-icon`, `--droplet-on`, `--droplet-label`, `--droplet-badge`, `--droplet-edge` (a hairline around the bar, for light bars on light pages), `--droplet-focus-ring`; the font is inherited.

```js
tabs.addEventListener('change', e => router.go(e.detail.index));
```

## Good to know
- Real tabs for assistive tech: a `tablist` with `tab` buttons, `aria-selected`, one tab stop and a visible focus ring.
- Once the water is still, nothing runs: no idle battery use for something that is always on screen.
- Handles resizing and rotation; long labels are shortened to fit.
- Respects prefers-reduced-motion: the ball simply slides across, with no dive, waves or splash.

## Files
- droplet-tabs.js: the component (its scene engine also runs in Node and returns SVG markup)
- preview.js: renders the demo video from that same SVG (@napi-rs/canvas + ffmpeg)
- droplet-tabs-demo.mp4 / droplet-tabs-demo.gif: 14-second demo (taps, a drag, other colours and tab counts)
- poster.png: still frame
- index.html: playground with a phone-sized page, colour themes and an event log
