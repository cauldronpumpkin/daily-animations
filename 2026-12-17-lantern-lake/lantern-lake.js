/*!
 * <lantern-lake> — a living lakeside scene in SVG: hills, a cabin, a rowboat with a lantern, fireflies,
 * drifting clouds, stars and water reflections. No dependencies, one file.
 *
 *   <script src="lantern-lake.js"></script>
 *   <lantern-lake time="dusk" style="width:100%;height:260px"></lantern-lake>
 *
 * The scene covers its box (like background-size: cover), so it works as a header, a card or a full screen.
 * Time of day (blends smoothly): dusk, night, dawn. cycle="20" moves through them on its own (seconds each).
 * Tap the water: a ripple spreads and the boat rocks. Tap the sky at night: a shooting star.
 * Pointer: gentle parallax across the layers, and fireflies drift toward it.
 *
 * Attributes: time="dusk|night|dawn", cycle="0" (seconds per time of day, 0 = stay), interactive="false"
 * Properties: el.time
 * Methods:    el.ripple(x, y), el.shootingStar(x, y)   (x, y in scene units: 0..400 wide, 0..300 tall)
 * Events:     "timechange" (detail.time), "tap" (detail.x, detail.y, detail.target = "water" | "sky" | "land")
 * Honours prefers-reduced-motion: no twinkling, drifting or idle ripples; taps still answer, softly.
 * The scene engine (LanternLake.Scene) also runs in Node and returns SVG markup, for video export.
 */
(function (root) {
  'use strict';
  const W = 400, H = 300, HORIZON = 192, TAU = Math.PI * 2;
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
  function orbPos(tod) {                                              // sun sets right at dusk, moon high at night, sun rises left at dawn
    const pts = [[292, 158], [268, 62], [112, 152]], i = Math.min(1, Math.floor(tod)), t = clamp(tod - i, 0, 1);
    const e = t * t * (3 - 2 * t);
    return [lerp(pts[i][0], pts[i + 1][0], e), lerp(pts[i][1], pts[i + 1][1], e) - Math.sin(e * Math.PI) * 26];
  }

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

  function hillPath(pts, base) { // smooth path through points, closed to `base`
    let d = `M${pts[0][0]} ${base} L${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; const mx = (x0 + x1) / 2; d += ` C${mx} ${y0} ${mx} ${y1} ${x1} ${y1}`; }
    return d + ` L${pts[pts.length - 1][0]} ${base} Z`;
  }
  const pine = (x, y, s) => `M${x} ${y - 22 * s} L${x + 5 * s} ${y - 12 * s} L${x + 3 * s} ${y - 12 * s} L${x + 8 * s} ${y - 3 * s} L${x + 1.2 * s} ${y - 3 * s} L${x + 1.2 * s} ${y} L${x - 1.2 * s} ${y} L${x - 1.2 * s} ${y - 3 * s} L${x - 8 * s} ${y - 3 * s} L${x - 3 * s} ${y - 12 * s} L${x - 5 * s} ${y - 12 * s} Z`;

  class Scene {
    constructor(opts = {}) {
      const R = rng(opts.seed || 7);
      this.time = TIMES.includes(opts.time) ? opts.time : 'dusk';
      this.tod = TIMES.indexOf(this.time); this.t = 0; this.cycle = opts.cycle || 0; this.cycleClock = 0;
      this.reduced = !!opts.reduced;
      this.ptr = [0, 0]; this.ptrTarget = [0, 0]; this.ptrOn = 0; this.ptrOnTarget = 0;
      this.ripples = []; this.star = null; this.rock = 0; this.rockV = 0; this.nextIdle = 2.5; this.idleN = 0;
      this.stars = Array.from({ length: 46 }, () => ({ x: R() * W * 1.1 - 20, y: R() * 150, r: 0.35 + R() * 0.9, ph: R() * TAU, sp: 0.6 + R() * 2.2 }));
      this.flies = Array.from({ length: 16 }, () => ({ x: 20 + R() * 190, y: 140 + R() * 50, ph: R() * TAU, a: 0.4 + R() * 0.9, b: 0.3 + R() * 0.7, blink: 0.7 + R() * 1.6 }));
      this.clouds = [[40, 52, 1.0, 3.2], [210, 34, 0.8, 2.1], [330, 78, 1.25, 4.0]];
      this._build(R);
    }
    _build(R) {
      const r = this.refs = {};
      const grad = (id, stops, x2 = 0, y2 = 1) => h('linearGradient', { id, x1: 0, y1: 0, x2, y2 }, stops.map((o, i) => (r[id + i] = h('stop', { offset: o, 'stop-color': '#000' }))));
      const radial = (id, op) => h('radialGradient', { id }, [r[id + 0] = h('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': op }), r[id + 1] = h('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0 })]);
      const defs = h('defs', {}, [grad('ll-sky', [0, 0.62, 1]), grad('ll-water', [0, 1]), radial('ll-orbglow', 0.7), radial('ll-lamp', 0.9), radial('ll-fly', 1), radial('ll-win', 0.8),
        h('linearGradient', { id: 'll-trail', x1: 0, y1: 0, x2: 1, y2: 0 }, [h('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 0 }), h('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 1 })]),
        h('clipPath', { id: 'll-waterclip' }, [h('rect', { x: -60, y: HORIZON, width: W + 120, height: H - HORIZON + 40 })])]);
      r.sky = h('rect', { x: -60, y: -40, width: W + 120, height: HORIZON + 41, fill: 'url(#ll-sky)' });
      r.starG = h('g', {}, this.stars.map(s => (s.n = h('circle', { cx: s.x, cy: s.y, r: s.r, fill: '#fff', opacity: 0 }))));
      r.orbGlow = h('circle', { r: 46, fill: 'url(#ll-orbglow)' });
      r.orb = h('circle', { r: 13 });
      r.orbG = h('g', {}, [r.orbGlow, r.orb]);
      r.cloudG = h('g', {}, this.clouds.map(([x, y, s]) => h('g', {}, [h('ellipse', { cx: 0, cy: 0, rx: 26 * s, ry: 7 * s }), h('ellipse', { cx: -12 * s, cy: -4 * s, rx: 13 * s, ry: 7 * s }), h('ellipse', { cx: 9 * s, cy: -6 * s, rx: 15 * s, ry: 9 * s })])));
      r.trail = h('line', { x1: 0, y1: 0, x2: 0, y2: 0, stroke: 'url(#ll-trail)', 'stroke-width': 1.4, 'stroke-linecap': 'round', opacity: 0 });
      const far = [[-60, 172], [10, 150], [70, 166], [140, 144], [210, 168], [280, 150], [350, 160], [460, 150]];
      r.far = h('path', { d: hillPath(far, HORIZON + 1) });
      const near = [[-60, 150], [0, 140], [55, 152], [110, 170], [160, 186], [200, 193]];
      const right = [[300, 193], [340, 180], [390, 168], [460, 160]];
      const trees = []; const tr = rng(19);
      [[-30, 146, 1.2], [-8, 141, 1.4], [14, 143, 1.1], [34, 148, 1.3], [128, 176, 0.8], [146, 181, 0.7], [352, 177, 0.9], [372, 172, 1.2], [398, 168, 1.0]].forEach(([x, y, s]) => trees.push(pine(x, y + 1, s * (0.9 + tr() * 0.2))));
      r.near = h('path', { d: hillPath(near, HORIZON + 1) + ' ' + hillPath(right, HORIZON + 1) });
      r.trees = h('path', { d: trees.join(' ') });
      // cabin
      r.cabin = h('path', { d: 'M74 160 L74 147 L84 139 L94 147 L94 160 Z M71 148 L84 137 L97 148 L95 149.5 L84 140 L73 149.5 Z M89 141 L89 136 L92 136 L92 143.5 Z' });
      r.winGlow = h('circle', { cx: 84, cy: 152, r: 16, fill: 'url(#ll-win)', opacity: 0 });
      r.win = h('rect', { x: 81, y: 149, width: 6, height: 5, rx: 0.6, opacity: 0 });
      r.land = h('g', {}, [r.near, r.trees, r.cabin, r.winGlow, r.win]);
      // water
      r.water = h('rect', { x: -60, y: HORIZON, width: W + 120, height: H - HORIZON + 40, fill: 'url(#ll-water)' });
      r.reflect = h('g', { opacity: 0.32, transform: `translate(0 ${2 * HORIZON}) scale(1 -1)` }, [r.farR = h('path', { d: r.far.a.d }), r.nearR = h('path', { d: r.near.a.d + ' ' + r.trees.a.d })]);
      r.glints = h('g', {}, Array.from({ length: 9 }, () => h('rect', { x: 0, y: 0, width: 10, height: 1.3, rx: 0.65, opacity: 0 })));
      r.rip = h('g', { fill: 'none', 'stroke-width': 0.9 }, Array.from({ length: 6 }, () => h('ellipse', { cx: 0, cy: 0, rx: 0, ry: 0, opacity: 0 })));
      // boat
      r.lampGlow = h('circle', { cx: 9, cy: -15, r: 18, fill: 'url(#ll-lamp)' });
      r.boatBody = h('path', { d: 'M-17 -3 L17 -3 Q14 4 8 5 L-9 5 Q-15 4 -17 -3 Z M8 -3 L8 -14 M8 -14 L11 -14' , 'stroke-width': 1, 'stroke-linecap': 'round' });
      r.lamp = h('rect', { x: 7.6, y: -17.4, width: 2.8, height: 3.4, rx: 0.8 });
      r.boatRefl = h('path', { d: 'M-15 5 L15 5 Q12 9 7 10 L-8 10 Q-13 9 -15 5 Z', opacity: 0.25 });
      r.lampRefl = h('ellipse', { cx: 9, cy: 15, rx: 2.4, ry: 6, opacity: 0.35 });
      r.boat = h('g', {}, [r.lampGlow, r.boatRefl, r.lampRefl, r.boatBody, r.lamp]);
      r.flyG = h('g', {}, this.flies.map(f => (f.n = h('g', { opacity: 0 }, [h('circle', { r: 5, fill: 'url(#ll-fly)' }), h('circle', { r: 0.9, fill: '#FFF6C2' })]))));
      r.skyG = h('g', {}, [r.starG, r.orbG, r.cloudG, r.trail]);
      r.farG = h('g', {}, [r.far]);
      r.waterG = h('g', { 'clip-path': 'url(#ll-waterclip)' }, [r.water, r.reflect, r.glints, r.rip]);
      this.root = h('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid slice', width: '100%', height: '100%' },
        [defs, r.sky, r.skyG, r.farG, r.waterG, r.land, r.boat, r.flyG]);
    }
    setTime(s) { if (TIMES.includes(s)) { this.time = s; this.cycleClock = 0; } }
    setPointer(x, y) { this.ptrTarget = [clamp(x, 0, W), clamp(y, 0, H)]; this.ptrOnTarget = 1; }
    clearPointer() { this.ptrOnTarget = 0; }
    ripple(x, y, strength = 1) { this.ripples.push({ x, y: Math.max(y, HORIZON + 4), age: 0, s: strength }); if (this.ripples.length > 6) this.ripples.shift(); }
    shootingStar(x = 120, y = 40) { this.star = { x, y, age: 0 }; }
    tap(x, y) {
      const tgt = y > HORIZON + 2 && !(x < 200 && y < this._landY(x)) ? 'water' : (y < this._skyLine(x) ? 'sky' : 'land');
      if (tgt === 'water') { this.ripple(x, y, 1.3); const dx = x - this._boatX(); if (Math.abs(dx) < 120) this.rockV += (this.reduced ? 0.6 : 2.2) * Math.sign(dx || 1) * (1 - Math.abs(dx) / 120) + (this.reduced ? 0 : 0.8); }
      else if (tgt === 'sky' && nightness(this.tod) > 0.35) this.shootingStar(x, y);
      return tgt;
    }
    _landY(x) { return x < 110 ? 150 + (x + 60) * 0.12 : 170 + (x - 110) * 0.25; }
    _skyLine(x) { return 160; }
    _boatX() { return 250 + Math.sin(this.t * 0.11) * 30; }
    update(dt) {
      dt = clamp(dt, 0, 0.1); const red = this.reduced;
      this.t += dt;
      if (this.cycle > 0) { this.cycleClock += dt; if (this.cycleClock >= this.cycle) { this.cycleClock = 0; this.time = TIMES[(TIMES.indexOf(this.time) + 1) % 3]; this.changed = true; } }
      const target = TIMES.indexOf(this.time);
      this.tod = approach(this.tod, target, red ? 1.2 : 0.9, dt);
      this.ptr[0] = approach(this.ptr[0], this.ptrTarget[0], 4, dt); this.ptr[1] = approach(this.ptr[1], this.ptrTarget[1], 4, dt);
      this.ptrOn = approach(this.ptrOn, this.ptrOnTarget, 3, dt);
      for (const rp of this.ripples) rp.age += dt * (red ? 0.6 : 1);
      this.ripples = this.ripples.filter(rp => rp.age < 2.6);
      if (this.star) { this.star.age += dt; if (this.star.age > 1.1) this.star = null; }
      // boat rocking: damped spring
      this.rockV += (-this.rock * 9 - this.rockV * 2.2) * dt; this.rock += this.rockV * dt;
      if (!red && this.t > this.nextIdle) { const R = rng(++this.idleN * 977); this.ripple(40 + R() * 320, HORIZON + 14 + R() * 80, 0.6); this.nextIdle = this.t + 3 + R() * 3; }
    }
    paint() {
      const r = this.refs, tod = this.tod, t = this.reduced ? 0 : this.t, night = nightness(tod), red = this.reduced;
      const c = k => colorAt(k, tod);
      const px = this.ptrOn * (this.ptr[0] / W - 0.5) * 2, py = this.ptrOn * (this.ptr[1] / H - 0.5) * 2;
      ['skyTop', 'skyMid', 'skyLow'].forEach((k, i) => set(r['ll-sky' + i], 'stop-color', c(k)));
      set(r['ll-water0'], 'stop-color', c('waterTop')); set(r['ll-water1'], 'stop-color', c('waterLow'));
      set(r['ll-orbglow0'], 'stop-color', c('orbGlow')); set(r['ll-orbglow0'], 'stop-opacity', 0.45 + 0.25 * night);
      set(r['ll-lamp0'], 'stop-color', '#FFC46B'); set(r['ll-lamp0'], 'stop-opacity', 0.25 + 0.6 * night);
      set(r['ll-fly0'], 'stop-color', '#E9FF8A'); set(r['ll-win0'], 'stop-color', '#FFB85C');
      set(r.skyG, 'transform', `translate(${-px * 2.5} ${-py * 1.5})`);
      for (const s of this.stars) set(s.n, 'opacity', night * (red ? 0.7 : 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t * s.sp + s.ph), 2)) * (s.y < 150 ? 1 : 0));
      const [ox, oy] = orbPos(tod); set(r.orbG, 'transform', `translate(${ox} ${oy})`); set(r.orb, 'fill', c('orb'));
      set(r.orbGlow, 'r', 44 + 8 * night + (red ? 0 : 2 * Math.sin(this.t * 0.8)));
      r.cloudG.kids.forEach((g, i) => { const [bx, by, s, sp] = this.clouds[i]; const x = ((bx + this.t * sp * (red ? 0.15 : 1)) % 520) - 60; set(g, 'transform', `translate(${x} ${by})`); set(g, 'fill', c('cloud')); set(g, 'opacity', 0.55 + 0.25 * (1 - night)); });
      if (this.star) { const a = this.star.age / 1.1, len = 70 * Math.min(1, a * 2.2), hx = this.star.x - 110 * a, hy = this.star.y + 60 * a; set(r.trail, 'x1', hx + len * 0.88); set(r.trail, 'y1', hy - len * 0.48); set(r.trail, 'x2', hx); set(r.trail, 'y2', hy); set(r.trail, 'opacity', Math.sin(Math.PI * Math.min(1, a))); }
      else set(r.trail, 'opacity', 0);
      set(r.farG, 'transform', `translate(${-px * 5} ${-py * 1})`); set(r.far, 'fill', c('farHill')); set(r.farR, 'fill', c('farHill'));
      set(r.land, 'transform', `translate(${-px * 9} 0)`); set(r.near, 'fill', c('nearHill')); set(r.trees, 'fill', c('tree')); set(r.cabin, 'fill', c('tree'));
      set(r.nearR, 'fill', c('nearHill')); set(r.reflect, 'transform', `translate(${-px * 7} ${2 * HORIZON}) scale(1 -1)`);
      const flick = red ? 1 : 0.88 + 0.12 * Math.sin(this.t * 13) * Math.sin(this.t * 7.7);
      set(r.win, 'fill', '#FFD27A'); set(r.win, 'opacity', clamp(night * 1.3, 0, 1) * flick); set(r.winGlow, 'opacity', night * flick);
      // glints: reflection of the sun or moon, a broken column of short strokes
      r.glints.kids.forEach((g, i) => {
        const y = HORIZON + 6 + i * 9 + (i * i) * 0.6, wv = red ? 0 : Math.sin(this.t * 1.7 + i * 1.3) * (2 + i * 0.6);
        const w = (22 - i * 1.6) * (0.75 + 0.25 * Math.sin(this.t * 2.3 + i * 2.1 * (red ? 0 : 1))), vis = oy < HORIZON ? 1 : 0;
        set(g, 'x', ox - px * 4 - w / 2 + wv); set(g, 'y', y); set(g, 'width', w); set(g, 'fill', c('glint')); set(g, 'opacity', vis * (0.75 - i * 0.06) * (0.55 + 0.45 * Math.max(night, 0.6)));
      });
      r.rip.kids.forEach((e, i) => {
        const rp = this.ripples[i]; if (!rp) { set(e, 'opacity', 0); return; }
        const a = rp.age, rx = (6 + a * 30) * rp.s * (0.6 + (rp.y - HORIZON) / 110);
        set(e, 'cx', rp.x - px * 6); set(e, 'cy', rp.y); set(e, 'rx', rx); set(e, 'ry', rx * 0.22); set(e, 'stroke', c('glint')); set(e, 'opacity', Math.max(0, 1 - a / 2.6) * 0.7);
      });
      const bx = this._boatX(), bob = red ? 0 : Math.sin(this.t * 1.6) * 1.3;
      const rot = (red ? 0 : Math.sin(this.t * 1.1) * 2.2) + this.rock * 9;
      set(r.boat, 'transform', `translate(${bx - px * 11} ${232 + bob}) rotate(${rot})`);
      set(r.boatBody, 'fill', c('tree')); set(r.boatBody, 'stroke', c('tree')); set(r.boatRefl, 'fill', c('tree'));
      set(r.lamp, 'fill', mixHex('#E8B46A', '#FFE3A0', night)); set(r.lampRefl, 'fill', '#FFC46B'); set(r.lampRefl, 'opacity', 0.15 + 0.35 * night);
      set(r.lampGlow, 'r', 18 * flick);
      this.flies.forEach((f, i) => {
        let x = f.x + Math.sin(this.t * f.a * (red ? 0.1 : 0.55) + f.ph) * 16 + Math.sin(this.t * f.b * 0.9 + i) * 7 * (red ? 0 : 1);
        let y = f.y + Math.cos(this.t * f.b * (red ? 0.1 : 0.5) + f.ph * 1.7) * 9;
        const dx = this.ptr[0] + px * 9 - x, dy = this.ptr[1] - y, d = Math.hypot(dx, dy);
        const pull = this.ptrOn * clamp(1 - d / 140, 0, 1) * 0.45; x += dx * pull; y += dy * pull;
        const glow = red ? 0.8 : Math.pow(Math.max(0, Math.sin(this.t * f.blink + f.ph)), 2.2);
        set(f.n, 'transform', `translate(${x - px * 9} ${y})`); set(f.n, 'opacity', clamp(night * 1.25 - 0.1, 0, 1) * (0.2 + 0.8 * glow));
      });
      return this.root;
    }
    svg() { return toStr(this.paint()); }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, TIMES, W, H, HORIZON };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  class LanternLakeElement extends HTMLElement {
    static get observedAttributes() { return ['time', 'cycle', 'interactive']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block;position:relative;width:320px;height:240px;overflow:hidden;touch-action:manipulation;-webkit-tap-highlight-color:transparent}svg{position:absolute;inset:0;display:block}</style>';
      this.scene = new Scene({ reduced: reducedQ ? reducedQ.matches : false });
      this.shadowRoot.appendChild(mount(this.scene.paint(), document));
      this._raf = 0; this._visible = true;
      this._frame = this._frame.bind(this);
      this._move = e => { if (this._on()) { const p = this._toScene(e); this.scene.setPointer(p[0], p[1]); } };
      this._leave = () => this.scene.clearPointer();
      this._down = e => {
        if (!this._on()) return;
        const [x, y] = this._toScene(e), target = this.scene.tap(x, y);
        this.dispatchEvent(new CustomEvent('tap', { detail: { x, y, target }, bubbles: true })); this._wake();
      };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    connectedCallback() {
      if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
      if (!this.hasAttribute('aria-label')) this.setAttribute('aria-label', 'Animated lakeside scene with a boat and fireflies');
      this.addEventListener('pointermove', this._move); this.addEventListener('pointerleave', this._leave); this.addEventListener('pointerdown', this._down);
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._wake();
    }
    disconnectedCallback() {
      this._connected = false; this._stop();
      this.removeEventListener('pointermove', this._move); this.removeEventListener('pointerleave', this._leave); this.removeEventListener('pointerdown', this._down);
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis);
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
      this.scene.setTime(v); if (!this._started) this.scene.tod = TIMES.indexOf(v); if (this.getAttribute('time') !== v) this.setAttribute('time', v);
      this.dispatchEvent(new CustomEvent('timechange', { detail: { time: v }, bubbles: true })); this._wake();
    }
    ripple(x, y) { this.scene.ripple(x, y, 1.3); this._wake(); }
    shootingStar(x, y) { this.scene.shootingStar(x, y); this._wake(); }
    _on() { return this.getAttribute('interactive') !== 'false'; }
    _toScene(e) { // map client point to viewBox units under "xMidYMid slice"
      const b = this.getBoundingClientRect(), s = Math.max(b.width / W, b.height / H) || 1;
      return [(e.clientX - b.left - (b.width - W * s) / 2) / s, (e.clientY - b.top - (b.height - H * s) / 2) / s];
    }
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
