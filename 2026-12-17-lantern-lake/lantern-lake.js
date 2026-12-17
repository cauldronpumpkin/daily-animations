/*!
 * <lantern-lake> — a living lakeside scene in SVG: hills, a cabin, a rowboat with a lantern, fireflies,
 * drifting clouds, stars and water reflections. No dependencies, one file.
 *
 *   <script src="lantern-lake.js"></script>
 *   <lantern-lake time="dusk" style="width:100%;height:260px"></lantern-lake>
 *
 * The scene lays itself out for the shape of its box: the shores stay anchored to the left and right edges,
 * the cabin and trees stay on the hillside, and the horizon stays in view, from a phone screen to a wide header.
 * Time of day (blends smoothly): dusk, night, dawn. cycle="20" moves through them on its own (seconds each).
 * Tap the water: a ripple spreads and the boat rocks. Tap the sky at night: a shooting star.
 * Pointer: gentle parallax across the layers, and fireflies drift toward it.
 *
 * Attributes: time="dusk|night|dawn", cycle="0" (seconds per time of day, 0 = stay), interactive="false"
 * Properties: el.time
 * Methods:    el.ripple(x, y), el.shootingStar(x, y)   (x, y from 0 to 1 across the box; default: a good spot)
 * Events:     "timechange" (detail.time), "tap" (detail.x, detail.y from 0 to 1, detail.target = "water" | "sky" | "land")
 * Honours prefers-reduced-motion: no twinkling, drifting or idle ripples; taps still answer, softly.
 * The scene engine (LanternLake.Scene) also runs in Node and returns SVG markup, for video export.
 */
(function (root) {
  'use strict';
  const H = 300, HORIZON = 192, TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const approach = (c, t, r, dt) => c + (t - c) * (1 - Math.exp(-r * dt));
  const f2 = x => Math.round(x * 100) / 100;
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mixHex = (a, b, t) => { const x = hex(a), y = hex(b); return '#' + x.map((v, i) => Math.round(lerp(v, y[i], t)).toString(16).padStart(2, '0')).join(''); };

  // Palettes at the three times of day; the scene interpolates between them (0 = dusk, 1 = night, 2 = dawn).
  const TIMES = ['dusk', 'night', 'dawn'];
  const PAL = {
    skyTop:    ['#2A1B3D', '#080D22', '#3C5584'],
    skyMid:    ['#9A4A6A', '#172149', '#D99BA0'],
    skyLow:    ['#F7A866', '#33396A', '#FFE0B2'],
    orb:       ['#FFC879', '#F3EED8', '#FFF0C4'],
    orbGlow:   ['#FF9A62', '#A9B8FF', '#FFD9A8'],
    cloud:     ['#C7708A', '#26305E', '#F4C6C0'],
    farHill:   ['#5B3452', '#1B2042', '#7A7AA0'],
    nearHill:  ['#2A1830', '#0C0E20', '#3A3A60'],
    tree:      ['#1E1124', '#07081A', '#2B2B4C'],
    waterTop:  ['#C77A70', '#283160', '#E9B9A6'],
    waterLow:  ['#2E1B34', '#080B1C', '#46497A'],
    glint:     ['#FFD7A0', '#F3EED8', '#FFF3D6'],
  };
  function colorAt(key, tod) { const p = PAL[key], i = Math.min(1, Math.floor(tod)), t = tod - i; return mixHex(p[i], p[i + 1], clamp(t, 0, 1)); }
  const nightness = tod => clamp(1 - Math.abs(tod - 1), 0, 1);       // 1 at night, 0 at dusk or dawn
  const smooth = t => t * t * (3 - 2 * t);

  // ---- tiny retained tree: the same nodes serialize to a string (Node) or mount as live SVG (browser) ----
  function h(tag, a = {}, kids = []) { return { tag, a: Object.assign({}, a), kids, el: null }; }
  function set(n, k, v) {
    if (typeof v === 'number') v = f2(v);
    if (n.a[k] === v) return; n.a[k] = v;
    if (n.el) n.el.setAttribute(k, v);
  }
  function toStr(n) {
    const attrs = Object.entries(n.a).map(([k, v]) => ` ${k}="${v}"`).join('');
    return n.kids.length ? `<${n.tag}${attrs}>${n.kids.map(toStr).join('')}</${n.tag}>` : `<${n.tag}${attrs}/>`;
  }
  function mount(n, doc) {
    const el = doc.createElementNS('http://www.w3.org/2000/svg', n.tag);
    for (const [k, v] of Object.entries(n.a)) el.setAttribute(k, v);
    n.kids.forEach(k => el.appendChild(mount(k, doc)));
    n.el = el; return el;
  }
  const poly = (pts, base) => `M${f2(pts[0][0])} ${base} ` + pts.map(([x, y]) => `L${f2(x)} ${f2(y)}`).join(' ') + ` L${f2(pts[pts.length - 1][0])} ${base} Z`;
  const pine = (x, y, s) => [[0, -22], [5, -12], [3, -12], [8, -3], [1.2, -3], [1.2, 2], [-1.2, 2], [-1.2, -3], [-8, -3], [-3, -12], [-5, -12]]
    .map(([dx, dy], i) => `${i ? 'L' : 'M'}${f2(x + dx * s)} ${f2(y + dy * s)}`).join(' ') + ' Z';

  // Layout for a box of a given aspect ratio (width / height). Scene units: the visible height is 300 for
  // ordinary shapes; very wide boxes show a 300 * 2.4 wide band around the horizon instead.
  function layout(aspect) {
    aspect = clamp(aspect || 4 / 3, 0.4, 6);
    const VW = clamp(H * aspect, 150, 720);
    const vh = Math.min(H, VW / aspect), y0 = vh < H ? clamp(HORIZON - 0.64 * vh, 0, H - vh) : 0;
    const LW = clamp(VW * 0.5, 92, 250), RW = VW < 210 ? 0 : clamp(VW * 0.28, 60, 165);
    // left shore: rises from the water at x = LW to a hilltop past the left edge
    const yL = x => { const u = x / LW; if (u >= 1) return HORIZON + 1; const p = Math.pow(1 - clamp(u, -0.3, 1), 1.55); return HORIZON + 1 - 52 * p * (1 + 0.08 * Math.sin(u * 9 + 0.6)); };
    // right shore: rises from the water at x = VW - RW to the right edge
    const yR = x => { if (!RW) return HORIZON + 1; const u = (VW - x) / RW; if (u >= 1) return HORIZON + 1; const p = Math.pow(1 - clamp(u, -0.3, 1), 1.7); return HORIZON + 1 - 30 * p * (1 + 0.1 * Math.sin(u * 7 + 2)); };
    const yF = x => 166 - 13 * Math.sin(x * 0.019 + 1.1) - 8 * Math.sin(x * 0.043 + 2.3) - 3 * Math.sin(x * 0.11 + 0.4);
    return { aspect, VW, vh, y0, LW, RW, yL, yR, yF };
  }

  class Scene {
    constructor(opts = {}) {
      this.seed = opts.seed || 7;
      this.time = TIMES.includes(opts.time) ? opts.time : 'dusk';
      this.tod = TIMES.indexOf(this.time); this.t = 0; this.cycle = opts.cycle || 0; this.cycleClock = 0;
      this.reduced = !!opts.reduced;
      this.ptr = [0.5, 0.5]; this.ptrTarget = [0.5, 0.5]; this.ptrOn = 0; this.ptrOnTarget = 0;   // pointer in 0..1 of the view
      this.ripples = []; this.star = null; this.rock = 0; this.rockV = 0; this.nextIdle = 2.5; this.idleN = 0;
      this.setAspect(opts.aspect || 4 / 3);
    }
    setAspect(aspect) {
      const L = layout(aspect);
      if (this.L && Math.abs(L.VW - this.L.VW) < 0.5 && Math.abs(L.vh - this.L.vh) < 0.5) return false;
      this.L = L; this._build(); return true;
    }
    _build() {
      const L = this.L, VW = L.VW, R = rng(this.seed), r = this.refs = {};
      this.stars = Array.from({ length: Math.round(46 * VW / 400) + 8 }, () => ({ x: R() * VW, y: 4 + R() * 140, r: 0.35 + R() * 0.9, ph: R() * TAU, sp: 0.6 + R() * 2.2 }));
      this.clouds = [[0.1, 52, 1.0, 3.2], [0.52, 34, 0.8, 2.1], [0.82, 78, 1.25, 4.0]];
      // fireflies hover over the left shore
      this.flies = Array.from({ length: Math.round(clamp(L.LW / 12, 8, 18)) }, () => { const x = (0.08 + R() * 0.8) * L.LW; return { x, y: L.yL(x) - 6 - R() * 26, ph: R() * TAU, a: 0.4 + R() * 0.9, b: 0.3 + R() * 0.7, blink: 0.7 + R() * 1.6 }; });

      const grad = (id, stops, extra = {}) => h('linearGradient', Object.assign({ id, x1: 0, y1: 0, x2: 0, y2: 1 }, extra), stops.map((o, i) => (r[id + i] = h('stop', { offset: o, 'stop-color': '#000' }))));
      const radial = (id, op) => h('radialGradient', { id }, [r[id + 0] = h('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': op }), r[id + 1] = h('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0 })]);
      const defs = h('defs', {}, [grad('ll-sky', [0, 0.62, 1], { gradientUnits: 'userSpaceOnUse', y1: 0, y2: HORIZON }),
        grad('ll-water', [0, 1], { gradientUnits: 'userSpaceOnUse', y1: HORIZON, y2: H }),
        grad('ll-fade', [0, 0.62, 1], { gradientUnits: 'userSpaceOnUse', y1: HORIZON, y2: H }),
        radial('ll-orbglow', 0.7), radial('ll-lamp', 0.9), radial('ll-fly', 1), radial('ll-win', 0.8),
        h('linearGradient', { id: 'll-trail', x1: 0, y1: 0, x2: 1, y2: 0 }, [h('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 0 }), h('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 1 })])]);
      const X0 = -40, X1 = VW + 40, step = 2, xs = []; for (let x = X0; x <= X1; x += step) xs.push(x);

      r.sky = h('rect', { x: X0, y: -10, width: X1 - X0, height: HORIZON + 11, fill: 'url(#ll-sky)' });
      r.starG = h('g', {}, this.stars.map(s => (s.n = h('circle', { cx: f2(s.x), cy: f2(s.y), r: f2(s.r), fill: '#fff', opacity: 0 }))));
      r.orbGlow = h('circle', { r: 46, fill: 'url(#ll-orbglow)' }); r.orb = h('circle', { r: 13 });
      r.orbG = h('g', {}, [r.orbGlow, r.orb]);
      r.cloudG = h('g', {}, this.clouds.map(([, , s]) => h('g', {}, [h('ellipse', { cx: 0, cy: 0, rx: 26 * s, ry: 7 * s }), h('ellipse', { cx: -12 * s, cy: -4 * s, rx: 13 * s, ry: 7 * s }), h('ellipse', { cx: 9 * s, cy: -6 * s, rx: 15 * s, ry: 9 * s })])));
      r.trail = h('line', { x1: 0, y1: 0, x2: 0, y2: 0, stroke: 'url(#ll-trail)', 'stroke-width': 1.4, 'stroke-linecap': 'round', opacity: 0 });

      // far hills across the whole width
      const farD = poly(xs.map(x => [x, L.yF(x)]), HORIZON + 1);
      // shores, trees and cabin, all placed on the hill surface
      const leftPts = xs.filter(x => x <= L.LW + step).map(x => [x, L.yL(x)]);
      const rightPts = L.RW ? xs.filter(x => x >= VW - L.RW - step).map(x => [x, L.yR(x)]) : [];
      const T = rng(this.seed + 11), trees = [];
      const onLeft = (u, s) => { const x = u * L.LW; trees.push(pine(x, L.yL(x) + 1.5, s * (0.9 + T() * 0.2))); };
      [[-0.06, 1.25], [0.05, 1.4], [0.15, 1.15], [0.25, 1.3], [0.64, 0.95], [0.74, 0.85], [0.83, 0.72]].forEach(([u, s]) => onLeft(u, s));
      if (L.RW) [[0.18, 1.0], [0.4, 1.2], [0.62, 0.9], [0.85, 0.75]].forEach(([u, s]) => { const x = VW - u * L.RW; trees.push(pine(x, L.yR(x) + 1.5, s * (0.9 + T() * 0.2))); });
      // cabin: sits where the hillside is gentlest between the tree groups; its base reaches below the ground,
      // and the hill is drawn over it, so it never floats on the slope
      const cx = 0.43 * L.LW, cw = 20, gl = L.yL(cx - cw / 2), gr = L.yL(cx + cw / 2), base = Math.max(gl, gr) + 3, top = Math.min(gl, gr) - 13;
      this.cabinWin = [cx, top + 6];
      const cabinD = `M${f2(cx - 10)} ${f2(base)} L${f2(cx - 10)} ${f2(top)} L${f2(cx)} ${f2(top - 8)} L${f2(cx + 10)} ${f2(top)} L${f2(cx + 10)} ${f2(base)} Z ` +
        `M${f2(cx - 13)} ${f2(top + 1)} L${f2(cx)} ${f2(top - 10)} L${f2(cx + 13)} ${f2(top + 1)} L${f2(cx + 11)} ${f2(top + 2.5)} L${f2(cx)} ${f2(top - 7)} L${f2(cx - 11)} ${f2(top + 2.5)} Z ` +
        `M${f2(cx + 5)} ${f2(top - 4)} L${f2(cx + 5)} ${f2(top - 10)} L${f2(cx + 8)} ${f2(top - 10)} L${f2(cx + 8)} ${f2(top - 1.5)} Z`;
      const landD = poly(leftPts, HORIZON + 1) + (rightPts.length ? ' ' + poly(rightPts, HORIZON + 1) : '');
      r.far = h('path', { d: farD });
      r.trees = h('path', { d: trees.join(' ') }); r.cabin = h('path', { d: cabinD }); r.near = h('path', { d: landD });
      r.winGlow = h('circle', { cx: f2(cx), cy: f2(top + 6), r: 16, fill: 'url(#ll-win)', opacity: 0 });
      r.win = h('rect', { x: f2(cx - 3), y: f2(top + 3.5), width: 6, height: 5, rx: 0.6, opacity: 0 });
      r.land = h('g', {}, [r.cabin, r.trees, r.near, r.winGlow, r.win]);
      // water and reflections: each reflection moves with its own layer and fades with depth
      const mirror = `translate(0 ${2 * HORIZON}) scale(1 -1)`;
      r.water = h('rect', { x: X0, y: HORIZON, width: X1 - X0, height: H - HORIZON + 10, fill: 'url(#ll-water)' });
      r.farRG = h('g', {}, [r.farR = h('path', { d: farD, transform: mirror })]);
      r.landRG = h('g', {}, [r.landR = h('g', { transform: mirror }, [r.cabinR = h('path', { d: cabinD }), r.treesR = h('path', { d: trees.join(' ') }), r.nearR = h('path', { d: landD })])]);
      r.reflect = h('g', { opacity: 0.55 }, [r.farRG, r.landRG]);
      r.fade = h('rect', { x: X0, y: HORIZON, width: X1 - X0, height: H - HORIZON + 10, fill: 'url(#ll-fade)' });
      r.glints = h('g', {}, Array.from({ length: 9 }, () => h('rect', { x: 0, y: 0, width: 10, height: 1.3, rx: 0.65, opacity: 0 })));
      r.rip = h('g', { fill: 'none', 'stroke-width': 0.9 }, Array.from({ length: 6 }, () => h('ellipse', { cx: 0, cy: 0, rx: 0, ry: 0, opacity: 0 })));
      r.shoreLine = h('rect', { x: X0, y: HORIZON, width: X1 - X0, height: 0.7, opacity: 0.35 });
      // boat
      r.lampGlow = h('circle', { cx: 9, cy: -15, r: 18, fill: 'url(#ll-lamp)' });
      r.boatBody = h('path', { d: 'M-17 -3 L17 -3 Q14 4 8 5 L-9 5 Q-15 4 -17 -3 Z M8 -3 L8 -14 M8 -14 L11 -14', 'stroke-width': 1, 'stroke-linecap': 'round' });
      r.lamp = h('rect', { x: 7.6, y: -17.4, width: 2.8, height: 3.4, rx: 0.8 });
      r.boatRefl = h('path', { d: 'M-15 5 L15 5 Q12 9 7 10 L-8 10 Q-13 9 -15 5 Z', opacity: 0.25 });
      r.lampRefl = h('ellipse', { cx: 9, cy: 15, rx: 2.4, ry: 6, opacity: 0.35 });
      r.boat = h('g', {}, [r.lampGlow, r.boatRefl, r.lampRefl, r.boatBody, r.lamp]);
      r.flyG = h('g', {}, this.flies.map(f => (f.n = h('g', { opacity: 0 }, [h('circle', { r: 5, fill: 'url(#ll-fly)' }), h('circle', { r: 0.9, fill: '#FFF6C2' })]))));
      r.skyG = h('g', {}, [r.starG, r.orbG, r.cloudG, r.trail]);
      r.farG = h('g', {}, [r.far]);
      this.root = h('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 ${f2(L.y0)} ${f2(VW)} ${f2(L.vh)}`, preserveAspectRatio: 'xMidYMid slice', width: '100%', height: '100%' },
        [defs, r.sky, r.skyG, r.farG, r.water, r.reflect, r.fade, r.glints, r.rip, r.shoreLine, r.land, r.boat, r.flyG]);
    }
    // ---- input, in scene units (see toScene) ----
    toScene(fx, fy) { return [fx * this.L.VW, this.L.y0 + fy * this.L.vh]; }
    setTime(s) { if (TIMES.includes(s)) { this.time = s; this.cycleClock = 0; } }
    setPointer(fx, fy) { this.ptrTarget = [clamp(fx, 0, 1), clamp(fy, 0, 1)]; this.ptrOnTarget = 1; }
    clearPointer() { this.ptrOnTarget = 0; }
    ripple(x, y, strength = 1) { this.ripples.push({ x, y: Math.max(y, HORIZON + 4), age: 0, s: strength }); if (this.ripples.length > 6) this.ripples.shift(); }
    shootingStar(x, y) { this.star = { x: x == null ? this.L.VW * 0.4 : x, y: y == null ? Math.max(this.L.y0 + 20, 40) : y, age: 0 }; }
    targetAt(x, y) { const L = this.L; if (y > HORIZON + 1) return 'water'; if (y >= Math.min(L.yL(x), L.yR(x), L.yF(x))) return 'land'; return 'sky'; }
    tap(x, y) {
      const tgt = this.targetAt(x, y);
      if (tgt === 'water') { this.ripple(x, y, 1.3); const dx = x - this._boatX(); if (Math.abs(dx) < 120) this.rockV += (this.reduced ? 0.6 : 2.2) * Math.sign(dx || 1) * (1 - Math.abs(dx) / 120) + (this.reduced ? 0 : 0.8); }
      else if (tgt === 'sky' && nightness(this.tod) > 0.35) this.shootingStar(x, y);
      return tgt;
    }
    _boatX() { const L = this.L, lo = L.LW + 22, hi = L.VW - Math.max(L.RW * 0.6, 22), mid = lerp(lo, hi, 0.45), amp = Math.max(0, Math.min(L.VW * 0.07, (hi - lo) / 2 - 4)); return mid + Math.sin(this.t * 0.11) * amp; }
    _orbPos(tod) { // sun sets on the right at dusk, moon high at night, sun rises on the left at dawn
      const V = this.L.VW, pts = [[V * 0.73, 158], [V * 0.67, 62], [V * 0.28, 152]], i = Math.min(1, Math.floor(tod)), e = smooth(clamp(tod - i, 0, 1));
      return [lerp(pts[i][0], pts[i + 1][0], e), lerp(pts[i][1], pts[i + 1][1], e) - Math.sin(e * Math.PI) * 26];
    }
    update(dt) {
      dt = clamp(dt, 0, 0.1); const red = this.reduced;
      this.t += dt;
      if (this.cycle > 0) { this.cycleClock += dt; if (this.cycleClock >= this.cycle) { this.cycleClock = 0; this.time = TIMES[(TIMES.indexOf(this.time) + 1) % 3]; this.changed = true; } }
      this.tod = approach(this.tod, TIMES.indexOf(this.time), red ? 1.2 : 0.9, dt);
      this.ptr[0] = approach(this.ptr[0], this.ptrTarget[0], 4, dt); this.ptr[1] = approach(this.ptr[1], this.ptrTarget[1], 4, dt);
      this.ptrOn = approach(this.ptrOn, this.ptrOnTarget, 3, dt);
      for (const rp of this.ripples) rp.age += dt * (red ? 0.6 : 1);
      this.ripples = this.ripples.filter(rp => rp.age < 2.6);
      if (this.star) { this.star.age += dt; if (this.star.age > 1.1) this.star = null; }
      this.rockV += (-this.rock * 9 - this.rockV * 2.2) * dt; this.rock += this.rockV * dt;
      if (!red && this.t > this.nextIdle) { const Rr = rng(++this.idleN * 977), L = this.L; this.ripple(L.LW * 0.6 + Rr() * (L.VW - L.LW * 0.6), HORIZON + 14 + Rr() * 80, 0.6); this.nextIdle = this.t + 3 + Rr() * 3; }
    }
    paint() {
      const r = this.refs, L = this.L, tod = this.tod, t = this.reduced ? 0 : this.t, night = nightness(tod), red = this.reduced;
      const c = k => colorAt(k, tod);
      const px = this.ptrOn * (this.ptr[0] - 0.5) * 2, py = this.ptrOn * (this.ptr[1] - 0.5) * 2;
      const P = { sky: -px * 2.5, far: -px * 5, land: -px * 9 };   // parallax offsets per layer
      ['skyTop', 'skyMid', 'skyLow'].forEach((k, i) => set(r['ll-sky' + i], 'stop-color', c(k)));
      const wt = c('waterTop'), wl = c('waterLow');
      set(r['ll-water0'], 'stop-color', wt); set(r['ll-water1'], 'stop-color', wl);
      // the fade matches the water colour at its own depth, so deep reflections melt into the lake
      set(r['ll-fade0'], 'stop-color', wt); set(r['ll-fade0'], 'stop-opacity', 0);
      set(r['ll-fade1'], 'stop-color', mixHex(wt, wl, 0.62)); set(r['ll-fade1'], 'stop-opacity', 1);
      set(r['ll-fade2'], 'stop-color', wl); set(r['ll-fade2'], 'stop-opacity', 1);
      set(r['ll-orbglow0'], 'stop-color', c('orbGlow')); set(r['ll-orbglow0'], 'stop-opacity', 0.45 + 0.25 * night);
      set(r['ll-lamp0'], 'stop-color', '#FFC46B'); set(r['ll-lamp0'], 'stop-opacity', 0.25 + 0.6 * night);
      set(r['ll-fly0'], 'stop-color', '#E9FF8A'); set(r['ll-win0'], 'stop-color', '#FFB85C');
      set(r.skyG, 'transform', `translate(${P.sky} ${-py * 1.5})`);
      for (const s of this.stars) set(s.n, 'opacity', night * (red ? 0.7 : 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t * s.sp + s.ph), 2)));
      const [ox, oy] = this._orbPos(tod); set(r.orbG, 'transform', `translate(${ox} ${oy})`); set(r.orb, 'fill', c('orb'));
      set(r.orbGlow, 'r', 44 + 8 * night + (red ? 0 : 2 * Math.sin(this.t * 0.8)));
      const span = L.VW + 140;
      r.cloudG.kids.forEach((g, i) => { const [fx, by, , sp] = this.clouds[i]; const x = ((fx * L.VW + 70 + this.t * sp * (red ? 0.15 : 1)) % span) - 70; set(g, 'transform', `translate(${x} ${by})`); set(g, 'fill', c('cloud')); set(g, 'opacity', 0.55 + 0.25 * (1 - night)); });
      if (this.star) { const a = this.star.age / 1.1, len = 70 * Math.min(1, a * 2.2), hx = this.star.x - 110 * a, hy = this.star.y + 60 * a; set(r.trail, 'x1', hx + len * 0.88); set(r.trail, 'y1', hy - len * 0.48); set(r.trail, 'x2', hx); set(r.trail, 'y2', hy); set(r.trail, 'opacity', Math.sin(Math.PI * Math.min(1, a))); }
      else set(r.trail, 'opacity', 0);
      set(r.farG, 'transform', `translate(${P.far} 0)`); set(r.farRG, 'transform', `translate(${P.far} 0)`);
      set(r.land, 'transform', `translate(${P.land} 0)`); set(r.landRG, 'transform', `translate(${P.land} 0)`);
      set(r.far, 'fill', c('farHill')); set(r.farR, 'fill', c('farHill'));
      for (const k of ['near', 'nearR']) set(r[k], 'fill', c('nearHill'));
      for (const k of ['trees', 'cabin', 'treesR', 'cabinR']) set(r[k], 'fill', c('tree'));
      set(r.shoreLine, 'fill', c('glint'));
      const flick = red ? 1 : 0.88 + 0.12 * Math.sin(this.t * 13) * Math.sin(this.t * 7.7);
      set(r.win, 'fill', '#FFD27A'); set(r.win, 'opacity', clamp(night * 1.3, 0, 1) * flick); set(r.winGlow, 'opacity', night * flick);
      r.glints.kids.forEach((g, i) => {
        const y = HORIZON + 6 + i * 9 + (i * i) * 0.6, wv = red ? 0 : Math.sin(this.t * 1.7 + i * 1.3) * (2 + i * 0.6);
        const w = (22 - i * 1.6) * (0.75 + 0.25 * Math.sin(this.t * 2.3 + i * 2.1 * (red ? 0 : 1))), vis = oy < HORIZON ? 1 : 0;
        set(g, 'x', ox + P.sky - w / 2 + wv); set(g, 'y', y); set(g, 'width', w); set(g, 'fill', c('glint')); set(g, 'opacity', vis * (0.75 - i * 0.06) * (0.55 + 0.45 * Math.max(night, 0.6)));
      });
      r.rip.kids.forEach((e, i) => {
        const rp = this.ripples[i]; if (!rp) { set(e, 'opacity', 0); return; }
        const a = rp.age, rx = (6 + a * 30) * rp.s * (0.6 + (rp.y - HORIZON) / 110);
        set(e, 'cx', rp.x); set(e, 'cy', rp.y); set(e, 'rx', rx); set(e, 'ry', rx * 0.22); set(e, 'stroke', c('glint')); set(e, 'opacity', Math.max(0, 1 - a / 2.6) * 0.7);
      });
      const bx = this._boatX(), bob = red ? 0 : Math.sin(this.t * 1.6) * 1.3;
      const rot = (red ? 0 : Math.sin(this.t * 1.1) * 2.2) + this.rock * 9;
      set(r.boat, 'transform', `translate(${bx} ${232 + bob}) rotate(${rot})`);
      set(r.boatBody, 'fill', c('tree')); set(r.boatBody, 'stroke', c('tree')); set(r.boatRefl, 'fill', c('tree'));
      set(r.lamp, 'fill', mixHex('#E8B46A', '#FFE3A0', night)); set(r.lampRefl, 'fill', '#FFC46B'); set(r.lampRefl, 'opacity', 0.15 + 0.35 * night);
      set(r.lampGlow, 'r', 18 * flick);
      const [qx, qy] = this.toScene(this.ptr[0], this.ptr[1]);
      this.flies.forEach((f, i) => {
        let x = f.x + Math.sin(this.t * f.a * (red ? 0.1 : 0.55) + f.ph) * 14 + Math.sin(this.t * f.b * 0.9 + i) * 6 * (red ? 0 : 1);
        let y = f.y + Math.cos(this.t * f.b * (red ? 0.1 : 0.5) + f.ph * 1.7) * 8;
        const dx = qx - P.land - x, dy = qy - y, d = Math.hypot(dx, dy);
        const pull = this.ptrOn * clamp(1 - d / 140, 0, 1) * 0.45; x += dx * pull; y += dy * pull;
        const glow = red ? 0.8 : Math.pow(Math.max(0, Math.sin(this.t * f.blink + f.ph)), 2.2);
        set(f.n, 'transform', `translate(${x + P.land} ${y})`); set(f.n, 'opacity', clamp(night * 1.25 - 0.1, 0, 1) * (0.2 + 0.8 * glow));
      });
      return this.root;
    }
    svg() { return toStr(this.paint()); }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, TIMES, H, HORIZON, layout };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  class LanternLakeElement extends HTMLElement {
    static get observedAttributes() { return ['time', 'cycle', 'interactive']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block;position:relative;width:320px;height:240px;overflow:hidden;touch-action:manipulation;-webkit-tap-highlight-color:transparent}svg{position:absolute;inset:0;display:block}</style>';
      this.scene = new Scene({ reduced: reducedQ ? reducedQ.matches : false });
      this._mount();
      this._raf = 0; this._visible = true;
      this._frame = this._frame.bind(this);
      this._move = e => { if (this._on()) { const [fx, fy] = this._frac(e); this.scene.setPointer(fx, fy); this._wake(); } };
      this._leave = () => { this.scene.clearPointer(); this._wake(); };
      this._down = e => {
        if (!this._on()) return;
        const [fx, fy] = this._frac(e), [x, y] = this.scene.toScene(fx, fy), target = this.scene.tap(x, y);
        this.dispatchEvent(new CustomEvent('tap', { detail: { x: fx, y: fy, target }, bubbles: true })); this._wake();
      };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _mount() {
      const old = this.shadowRoot.querySelector('svg'); const svg = mount(this.scene.paint(), document);
      if (old) old.replaceWith(svg); else this.shadowRoot.appendChild(svg);
    }
    _fit() { const w = this.clientWidth, h = this.clientHeight; if (w > 0 && h > 0 && this.scene.setAspect(w / h)) this._mount(); }
    connectedCallback() {
      if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
      if (!this.hasAttribute('aria-label')) this.setAttribute('aria-label', 'Animated lakeside scene with a boat and fireflies');
      this.addEventListener('pointermove', this._move); this.addEventListener('pointerleave', this._leave); this.addEventListener('pointerdown', this._down);
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => { this._fit(); this._wake(); }); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._fit(); this._wake();
    }
    disconnectedCallback() {
      this._connected = false; this._stop();
      this.removeEventListener('pointermove', this._move); this.removeEventListener('pointerleave', this._leave); this.removeEventListener('pointerdown', this._down);
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis);
      if (this._ro) this._ro.disconnect();
      if (this._io) this._io.disconnect();
    }
    attributeChangedCallback(n, _o, v) {
      if (n === 'time') this.time = v || 'dusk';
      if (n === 'cycle') this.scene.cycle = Math.max(0, parseFloat(v) || 0);
      this._wake();
    }
    get time() { return this.scene.time; }
    set time(v) {
      if (!TIMES.includes(v) || v === this.scene.time) return;
      this.scene.setTime(v); if (!this._started) this.scene.tod = TIMES.indexOf(v);
      if (this.getAttribute('time') !== v) this.setAttribute('time', v);
      this.dispatchEvent(new CustomEvent('timechange', { detail: { time: v }, bubbles: true })); this._wake();
    }
    ripple(fx = 0.65, fy = 0.8) { const [x, y] = this.scene.toScene(fx, fy); this.scene.ripple(x, y, 1.3); this._wake(); }
    shootingStar(fx, fy) { if (fx == null) this.scene.shootingStar(); else { const [x, y] = this.scene.toScene(fx, fy); this.scene.shootingStar(x, y); } this._wake(); }
    _on() { return this.getAttribute('interactive') !== 'false'; }
    _frac(e) { const b = this.getBoundingClientRect(); return [(e.clientX - b.left) / Math.max(b.width, 1), (e.clientY - b.top) / Math.max(b.height, 1)]; }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) {
      this._raf = 0; this._started = true; const dt = (now - this._last) / 1000; this._last = now;
      this.scene.update(dt);
      if (this.scene.changed) { this.scene.changed = false; this.setAttribute('time', this.scene.time); this.dispatchEvent(new CustomEvent('timechange', { detail: { time: this.scene.time }, bubbles: true })); }
      this.scene.paint();
      const s = this.scene, settled = Math.abs(s.tod - TIMES.indexOf(s.time)) < 0.002 && !s.ripples.length && !s.star && Math.abs(s.rock) + Math.abs(s.rockV) < 0.001 && Math.abs(s.ptrOn - s.ptrOnTarget) < 0.01 && !s.cycle;
      if (s.reduced && settled) return; // reduced motion: rest once nothing is changing
      this._raf = requestAnimationFrame(this._frame);
    }
  }
  LanternLakeElement.Scene = Scene;
  root.LanternLake = LanternLakeElement;
  if (!customElements.get('lantern-lake')) customElements.define('lantern-lake', LanternLakeElement);
})(typeof window !== 'undefined' ? window : globalThis);
