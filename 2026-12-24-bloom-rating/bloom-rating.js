/*!
 * <bloom-rating> — a star rating made of flowers: buds stretch up and bloom one after another as you rate,
 * smile once open, lean when your pointer brushes past, and drop a petal when you take a point back.
 * Live SVG with spring physics. No dependencies, one file.
 *
 *   <script src="bloom-rating.js"></script>
 *   <bloom-rating value="3" label="Rate your stay" style="width:240px;height:88px"></bloom-rating>
 *
 * Click or tap a flower, drag across the row, or use the arrow keys, Home, End and the number keys.
 * It is a real slider for assistive tech: role="slider", aria-valuenow, "3 out of 5", focusable, visible focus ring.
 * Attributes: value="0..max", max="5" (3 to 10), label, clearable (tapping the current value again clears it),
 *             readonly, disabled, color="#FF5F93" (one petal colour for all; default runs from butter to violet)
 * Properties: el.value, el.max
 * Methods:    el.celebrate() — a wave through the open flowers with a puff of pollen (plays by itself on a full score)
 * Events:     "input" while dragging, "change" when a rating is chosen (both detail.value); not when you set it in code
 * CSS:        --bloom-focus-ring (focus ring colour)
 * Transparent background, keeps its shape in any box (centred). Honours prefers-reduced-motion.
 * The scene engine (BloomRating.Scene) also runs in Node and returns SVG markup, for video export.
 */
(function (root) {
  'use strict';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const f2 = x => Math.round(x * 100) / 100;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const toHex = c => '#' + c.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const x = hex(a), y = hex(b); t = clamp(t, 0, 1); return toHex(x.map((v, i) => lerp(v, y[i], t))); };
  function parseHex(c) { const m = typeof c === 'string' && c.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i); if (!m) return null; return '#' + (m[1].length === 3 ? m[1].split('').map(x => x + x).join('') : m[1]); }
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ---- tiny retained tree: the same nodes serialize to a string (Node) or mount as live SVG (browser) ----
  function h(tag, a = {}, kids = []) { return { tag, a: Object.assign({}, a), kids, el: null }; }
  function set(n, k, v) { if (typeof v === 'number') v = f2(v); if (n.a[k] === v) return; n.a[k] = v; if (n.el) n.el.setAttribute(k, v); }
  function toStr(n) { const at = Object.entries(n.a).map(([k, v]) => ` ${k}="${v}"`).join(''); return n.kids.length ? `<${n.tag}${at}>${n.kids.map(toStr).join('')}</${n.tag}>` : `<${n.tag}${at}/>`; }
  function mount(n, doc) { const el = doc.createElementNS('http://www.w3.org/2000/svg', n.tag); for (const [k, v] of Object.entries(n.a)) el.setAttribute(k, v); n.kids.forEach(k => el.appendChild(mount(k, doc))); n.el = el; return el; }

  // geometry, in drawing units: one flower per 44-wide cell, soil at the bottom
  const CELL = 44, PAD = 6, VH = 88, SOIL = 80, PETALS = 7;
  const RAMP = ['#FFC442', '#FF9B45', '#FF7566', '#F95C95', '#B56BF2'];
  const BUD = '#8FA97F', STEM = '#3FA067', STEM_OFF = '#7D9C80', EYE = '#5B3416';
  const petal = (l, w) => `M0 0 C${f2(w * 0.75)} ${f2(-l * 0.2)} ${f2(w * 1.15)} ${f2(-l)} 0 ${f2(-l)} C${f2(-w * 1.15)} ${f2(-l)} ${f2(-w * 0.75)} ${f2(-l * 0.2)} 0 0 Z`;

  class Scene {
    constructor(opts = {}) {
      this.reduced = !!opts.reduced; this.max = clamp(Math.round(opts.max || 5), 3, 10);
      this.value = clamp(Math.round(opts.value || 0), 0, this.max); this.hover = null; this.press = -1;
      this.color = parseHex(opts.color); this.t = 0; this.r = rng(opts.seed || 7); this.wave = -1e9;
      this.fl = Array.from({ length: this.max }, (_, i) => {
        const on = i < this.value ? 1 : 0;
        return { g: on, v: 0, goal: on, next: on, wait: 0, sw: 0, sv: 0, hop: 0, hv: 0, st: 0, drop: 0, dropT: 0, ph: i * 0.93 + this.r() * 0.6, blink: 2 + this.r() * 4, sq: 0 };
      });
      this.bits = Array.from({ length: this.max * 5 + 4 }, () => ({ on: false })); this.bi = 0;
      this._build();
    }
    get width() { return this.max * CELL + PAD * 2; }
    x(i) { return PAD + CELL * (i + 0.5); }
    petalColor(i) {
      if (this.color) return this.color;
      const u = this.max === 1 ? 0 : (i / (this.max - 1)) * (RAMP.length - 1), k = Math.min(RAMP.length - 2, Math.floor(u)); return mix(RAMP[k], RAMP[k + 1], u - k);
    }
    setColor(c) { this.color = parseHex(c); }
    // which flower is under a point (drawing units)
    at(x) { return clamp(Math.floor((x - PAD) / CELL) + 1, 1, this.max); }
    _goal(i) { // fully open when rated; half awake when the pointer is offering it; a little shy when it would be taken away
      const n = i + 1, hv = this.hover;
      if (hv == null) return n <= this.value ? 1 : 0;
      if (n <= this.value) return n <= hv ? 1 : 0.8;
      return n <= hv ? 0.42 : 0;
    }
    _retarget() { // flowers answer one after another, spreading from the first one that changes
      const ch = []; this.fl.forEach((f, i) => { const g = this._goal(i); if (g !== f.next) ch.push([i, g]); });
      if (!ch.length) return;
      const up = ch[0][1] > this.fl[ch[0][0]].next, order = up ? ch : ch.slice().reverse();
      order.forEach(([i, g], k) => { const f = this.fl[i]; f.next = g; f.wait = this.reduced ? 0 : k * 0.065; });
    }
    setValue(v, opts = {}) {
      v = clamp(Math.round(+v || 0), 0, this.max); const old = this.value; if (v === old) return false;
      this.value = v;
      if (opts.jump) { this.fl.forEach((f, i) => { f.g = f.goal = f.next = this._goal(i); f.v = 0; f.wait = 0; }); return true; }
      this._retarget();
      if (!this.reduced && v < old) for (let i = v; i < old; i++) if (this.fl[i].g > 0.6) { this.fl[i].drop = 2; this.fl[i].dropT = 0; } // it lets go of two petals as it closes
      if (v === this.max && old < v) this.wave = -(this.reduced ? 0 : 0.065 * (v - old) + 0.42); // once the last one is open
      else if (v < this.max) this.wave = this.wave < 0 ? 0 : this.wave;
      if (this.wave === 0) this.wave = -1e9;
      return true;
    }
    setHover(n) { n = n == null ? null : clamp(n, 1, this.max); if (n === this.hover) return; this.hover = n; this._retarget(); }
    setPress(n) { this.press = n == null ? -1 : n - 1; }
    brush(x, vx) { // the pointer passes at x (drawing units) with speed vx (units/s): flowers near it lean and spring back
      if (this.reduced) return;
      this.fl.forEach((f, i) => { const d = (x - this.x(i)) / 20; f.sv += clamp(vx, -900, 900) * 0.045 * Math.exp(-d * d); });
    }
    celebrate() { // waits for flowers that are still opening
      let w = 0; this.fl.forEach(f => { if (f.next > 0.9 && f.g < 0.85) w = Math.max(w, f.wait + 0.42); }); this.wave = w ? -w : 0.0001;
    }
    _spawn(b) { const o = this.bits[this.bi++ % this.bits.length]; Object.assign(o, { on: true, age: 0, life: 1, rot: 0, vr: 0, s: 1, kind: 0, sway: 0 }, b); }
    _headAt(i) { const f = this.fl[i], L = this._stem(f); return [this.x(i) + f.sw, SOIL - 3 - L]; }
    _stem(f) { return 17 + 31 * Math.max(-0.1, f.g) + f.hop; }
    update(dt) {
      dt = clamp(dt || 0, 0, 0.1); this.t += dt; const red = this.reduced;
      // the full-score wave: each open flower hops in turn and puffs pollen
      if (this.wave > -1e8) {
        const a = this.wave, b = a + dt; this.wave = b;
        if (b > 0) {
          let last = 0;
          for (let i = 0; i < this.max; i++) {
            const at = 0.001 + i * 0.075; last = at;
            if (a < at && b >= at && this.fl[i].next > 0.9 && !red) {
              this.fl[i].hv += 95; const [x, y] = this._headAt(i), c = this.petalColor(i);
              for (let k = 0; k < 3; k++) this._spawn({ kind: 1, x: x + (this.r() - 0.5) * 8, y: y - 11, vx: (this.r() - 0.5) * 48, vy: -26 - this.r() * 30, life: 0.9 + this.r() * 0.6, s: 0.8 + this.r() * 0.8, c: k ? '#FFD76A' : c, sway: this.r() * 6 });
            }
          }
          if (b > last) this.wave = -1e9;
        }
      }
      this.fl.forEach((f, i) => {
        if (f.goal !== f.next) { f.wait -= dt; if (f.wait <= 0) f.goal = f.next; }
        const k = red ? 260 : f.goal > f.g ? 150 : 110, c = red ? 32.5 : f.goal > 0.9 ? 12.5 : 16;
        f.blink -= dt; if (f.blink < -0.16) f.blink = 2.4 + this.r() * 4.5;
        let left = dt;
        while (left > 1e-6) {
          const s = Math.min(left, 1 / 240); left -= s;
          f.v += (k * (f.goal - f.g) - c * f.v) * s; f.g += f.v * s;
          f.sv += (-120 * f.sw - 6.5 * f.sv) * s; f.sw += f.sv * s; f.sw = clamp(f.sw, -15, 15);
          f.st += (clamp((f.v * 31 + f.hv) * 0.0011, -0.13, 0.13) - f.st) * (1 - Math.exp(-26 * s));
          f.hv += (-260 * f.hop - 15 * f.hv) * s; f.hop += f.hv * s;
          f.sq += ((this.press === i ? 1 : 0) - f.sq) * (1 - Math.exp(-26 * s));
        }
        if (f.drop && f.goal < 0.5 && f.g < 0.8) { // petals let go as the flower folds, one a moment after the other
          f.dropT -= dt;
          if (f.dropT <= 0) {
            const [x, y] = this._headAt(i), d = (f.drop === 2) === (i % 2 === 0) ? -1 : 1; f.drop--; f.dropT = 0.09;
            this._spawn({ kind: 2, x: x + d * 7, y: y - 1, vx: d * (12 + this.r() * 16), vy: -7 - this.r() * 8, life: 2.6, c: this.petalColor(i), rot: d * (55 + this.r() * 40), vr: d * (50 + this.r() * 120), fall: 38 + this.r() * 14, sway: this.r() * 6, s: 0.8 + this.r() * 0.12 });
          }
        }
        if (f.next > 0.9) f.drop = 0;
      });
      for (const b of this.bits) if (b.on) {
        b.age += dt; if (b.age >= b.life) { b.on = false; continue; }
        if (b.kind === 1) { b.vy += (-6 - b.vy) * (1 - Math.exp(-2.6 * dt)); b.vx *= Math.exp(-2.2 * dt); }
        else { b.vy += (b.fall - b.vy) * (1 - Math.exp(-4.5 * dt)); b.vx *= Math.exp(-1.6 * dt); }
        if (b.kind === 2 && b.y >= SOIL - 1.5) { b.y = SOIL - 1.5; b.vy = 0; b.vx = 0; b.vr = 0; b.rot += ((b.rot > 0 ? 82 : -82) - b.rot) * (1 - Math.exp(-9 * dt)); } // it comes to rest on the ground
        else { b.x += (b.vx + Math.sin(b.age * 5 + b.sway) * (b.kind === 2 ? 17 : 6)) * dt; b.y += b.vy * dt; b.rot += b.vr * dt; }
      }
    }
    get busy() {
      if (!this.reduced || this.bits.some(b => b.on) || this.wave > -1e8) return true;
      return this.fl.some((f, i) => f.goal !== f.next || Math.abs(f.goal - f.g) + Math.abs(f.v) + Math.abs(f.sw) + Math.abs(f.sv) * 0.1 + Math.abs(f.hop) > 0.002 || Math.abs(f.sq - (this.press === i ? 1 : 0)) > 0.01);
    }
    _build() {
      this.n = this.fl.map((f, i) => {
        const o = {};
        o.mound = h('path', { d: 'M-10 3 C-9 -3 -5 -4.2 0 -4.2 C5 -4.2 9 -3 10 3 Z', fill: '#8B624C', transform: `translate(${f2(this.x(i))} ${SOIL})` });
        o.stem = h('path', { fill: 'none', 'stroke-linecap': 'round', 'stroke-width': 2.6 });
        o.leafL = h('path', { d: 'M0 0 C-3 -7 -11 -8 -14 -5 C-11 0 -5 2 0 0 Z' }); o.leafR = h('path', { d: 'M0 0 C3 -7 11 -8 14 -5 C11 0 5 2 0 0 Z' });
        o.back = Array.from({ length: PETALS }, () => h('path')); o.front = Array.from({ length: PETALS }, () => h('path'));
        o.sepal = h('path', { d: 'M-4.4 -2.6 C-3.6 2.4 3.6 2.4 4.4 -2.6 C2.6 -1 1 -1.4 0 -3.4 C-1 -1.4 -2.6 -1 -4.4 -2.6 Z' });
        o.disc = h('circle', { r: 6.1 }); o.shade = h('path', { d: 'M-5.4 2.8 A6.1 6.1 0 0 0 5.4 2.8 A7.4 7.4 0 0 1 -5.4 2.8 Z', fill: '#C96A12', opacity: 0.28 });
        o.eyeL = h('ellipse', { cx: -2.1, cy: -0.7, rx: 0.85, fill: EYE }); o.eyeR = h('ellipse', { cx: 2.1, cy: -0.7, rx: 0.85, fill: EYE });
        o.mouth = h('path', { d: 'M-1.7 1.5 Q0 3.4 1.7 1.5', fill: 'none', stroke: EYE, 'stroke-width': 0.85, 'stroke-linecap': 'round' });
        o.face = h('g', {}, [o.disc, o.shade, o.eyeL, o.eyeR, o.mouth]);
        o.head = h('g', {}, [...o.back, ...o.front, o.sepal, o.face]);
        o.g = h('g', {}, [o.stem, o.leafL, o.leafR, o.head]);
        return o;
      });
      this.pb = this.bits.map(() => h('path', { opacity: 0 }));
      this.root = h('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${this.width} ${VH}`, preserveAspectRatio: 'xMidYMid meet', width: '100%', height: '100%' },
        [...this.n.map(o => o.g), ...this.n.map(o => o.mound), ...this.pb]);
    }
    paint() {
      const red = this.reduced;
      this.fl.forEach((f, i) => {
        const o = this.n[i], g = Math.max(-0.06, f.g), live = smooth(g / 0.85), cx = this.x(i), base = SOIL - 3;
        const breeze = red ? 0 : (Math.sin(this.t * 1.15 + f.ph) * 1.5 + Math.sin(this.t * 0.52 + f.ph * 2.3) * 1.1) * (0.45 + 0.55 * live);
        const L = this._stem(f) * (1 - 0.1 * f.sq), dx = f.sw + breeze, hx = cx + dx, hy = base - L + (dx * dx) / 60; // leaning lowers the head a touch
        const col = this.petalColor(i), pc = mix(BUD, col, smooth(g / 0.4)), stem = mix(STEM_OFF, STEM, live);
        set(o.stem, 'd', `M${f2(cx)} ${base + 3} C${f2(cx)} ${f2(base - L * 0.45)} ${f2(cx + dx * 0.55)} ${f2(base - L * 0.72)} ${f2(hx)} ${f2(hy)}`); set(o.stem, 'stroke', stem);
        const ls = 0.42 + 0.5 * clamp(g, 0, 1.15), ly = base - L * 0.24, lx = cx + dx * 0.06;
        set(o.leafL, 'transform', `translate(${f2(lx)} ${f2(ly)}) rotate(${f2(lerp(38, 4, live) + dx * 1.1)}) scale(${f2(ls)})`); set(o.leafR, 'transform', `translate(${f2(lx)} ${f2(ly + 2.5)}) rotate(${f2(lerp(-38, -10, live) + dx * 1.1)}) scale(${f2(ls * 0.86)})`);
        set(o.leafL, 'fill', stem); set(o.leafR, 'fill', mix(stem, '#1F6B45', 0.18));
        // petals: a tight fan pointing up (bud) that spreads into a full circle (bloom)
        const open = clamp((g - 0.12) / 0.88, 0, 1.06), l = lerp(11, 14.5, Math.min(1.08, Math.max(0, g))), w = lerp(4.4, 7.2, clamp(open, 0, 1.1));
        const fan = lerp(7, 360 / PETALS, smooth(open) + Math.max(0, open - 1)), df = petal(l, w), db = petal(l * 1.03, w * 0.96), dark = mix(pc, mix(col, '#7A2348', 0.35), 0.45);
        for (let k = 0; k < PETALS; k++) {
          const a = (k - (PETALS - 1) / 2) * fan;
          set(o.front[k], 'd', df); set(o.front[k], 'transform', `rotate(${f2(a)})`); set(o.front[k], 'fill', k % 2 ? pc : mix(pc, '#FFFFFF', 0.1));
          set(o.back[k], 'd', db); const last = k === PETALS - 1; set(o.back[k], 'transform', `rotate(${f2(last ? 180 : a + fan / 2)})`); if (last) set(o.back[k], 'opacity', f2(smooth((open - 0.86) / 0.12))); set(o.back[k], 'fill', dark);
        }
        const hs = lerp(0.8, 1, clamp(g, 0, 1.12)) * (1 + 0.1 * f.sq), vy = red ? 0 : f.st;
        set(o.head, 'transform', `translate(${f2(hx)} ${f2(hy)}) rotate(${f2(dx * 1.7)}) scale(${f2(hs * (1 - vy))} ${f2(hs * (1 + vy))})`);
        set(o.sepal, 'fill', stem); set(o.sepal, 'transform', `translate(0 ${f2(lerp(1.6, 0, open))})`); set(o.sepal, 'opacity', f2(1 - smooth((open - 0.35) / 0.3)));
        const fs = smooth((open - 0.3) / 0.6) * (1 + Math.max(0, g - 1) * 0.8), cc = hex(col), warm = cc[0] > 225 && cc[1] > 170 && cc[2] < 140; // on yellow petals the face turns orange
        set(o.face, 'transform', `scale(${f2(Math.max(0.001, fs))})`); set(o.face, 'opacity', fs > 0.02 ? 1 : 0); set(o.disc, 'fill', warm ? '#FF9A3D' : '#FFD25E');
        const bl = f.blink < 0 && !red ? Math.abs(f.blink + 0.08) / 0.08 : 1, ey = 1.15 * lerp(0.12, 1, clamp(bl, 0, 1));
        set(o.eyeL, 'ry', f2(ey)); set(o.eyeR, 'ry', f2(ey));
      });
      this.bits.forEach((b, i) => {
        const n = this.pb[i]; if (!b.on) { set(n, 'opacity', 0); return; }
        const u = b.age / b.life;
        if (b.kind === 1) { set(n, 'd', 'M-1.3 0 A1.3 1.3 0 1 0 1.3 0 A1.3 1.3 0 1 0 -1.3 0 Z'); set(n, 'opacity', f2(smooth(u / 0.12) * (1 - smooth((u - 0.45) / 0.55)) * smooth((b.y - 1) / 8))); }
        else { set(n, 'd', petal(12, 6)); set(n, 'opacity', f2(1 - smooth((u - 0.7) / 0.3))); }
        set(n, 'fill', b.c); set(n, 'transform', `translate(${f2(b.x)} ${f2(b.y)}) rotate(${f2(b.rot)}) scale(${f2(b.s)})`);
      });
      return this.root;
    }
    svg() { return toStr(this.paint()); }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, VH };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  class BloomRatingElement extends HTMLElement {
    static get observedAttributes() { return ['value', 'max', 'label', 'color', 'disabled', 'readonly']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:240px;height:88px;cursor:pointer;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;outline:none}:host([readonly]),:host([disabled]){cursor:default}:host([disabled]){opacity:.5}svg{position:absolute;inset:0;display:block;overflow:visible;pointer-events:none}.ring{position:absolute;box-sizing:border-box;border:2px solid var(--bloom-focus-ring,#2F7FD1);border-radius:14px;opacity:0;transition:opacity .12s;pointer-events:none}:host(:focus-visible) .ring{opacity:1}</style><div class="ring"></div>';
      this._ring = this.shadowRoot.querySelector('.ring');
      this._raf = 0; this._visible = true; this._p = null; this._ran = false; this._lm = null; this._raw = parseFloat(this.getAttribute('value')) || 0;
      this._rebuild();
      this._frame = this._frame.bind(this);
      const X = e => { const b = this._geom(); return (e.clientX - b.x) / b.s; };
      this._down = e => {
        if (this._off() || e.button > 0) return;
        if (this._p || !this._on(X(e))) return; const n = this.scene.at(X(e)); this._p = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: this.scene.value, n0: n, moved: false };
        try { this.setPointerCapture(e.pointerId); } catch (_) { /* not capturable */ }
        this.scene.setPress(n); this._wake();
      };
      this._move = e => {
        if (this._off()) return; const x = X(e), now = performance.now(), n = this.scene.at(x);
        if (this._lm && now - this._lm.t < 120 && now > this._lm.t) this.scene.brush(x, ((x - this._lm.x) / (now - this._lm.t)) * 1000 * Math.min(1, (now - this._lm.t) / 16));
        this._lm = { x, t: now };
        const p = this._p;
        if (p && e.pointerId === p.id) {
          if (Math.abs(e.clientX - p.x0) > 6) p.moved = true;
          if (p.moved) { this.scene.setPress(n); this.scene.setHover(null); const z = x < PAD ? 0 : n; if (this._set(z)) this._emit('input'); }
        } else if (!p && e.pointerType === 'mouse') this.scene.setHover(this._on(x) ? n : null);
        if (p && !p.moved && Math.abs(e.clientY - p.y0) > 30) { this._p = null; this.scene.setPress(null); } // slid away: not a tap
        this._wake();
      };
      this._up = e => {
        const p = this._p; if (!p || e.pointerId !== p.id) return;
        this._p = null; this.scene.setPress(null);
        if (!p.moved) { const n = this.scene.at(X(e)); this.scene.setHover(null); this._set(n === p.from && this.hasAttribute('clearable') ? 0 : n); }
        if (this.scene.value !== p.from) this._emit('change'); this._wake();
      };
      this._cancel = () => { const p = this._p; if (!p) return; this._p = null; this.scene.setPress(null); if (this.scene.value !== p.from) { this._set(p.from); this._emit('input'); } this._wake(); };
      this._leave = () => { this._lm = null; this.scene.setHover(null); this._wake(); };
      this._key = e => {
        if (this._off() || e.altKey || e.ctrlKey || e.metaKey) return; const v = this.scene.value, M = this.scene.max; let n = null;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') n = v + 1; else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') n = v - 1;
        else if (e.key === 'Home') n = 0; else if (e.key === 'End') n = M; else if (/^[0-9]$/.test(e.key) && +e.key <= M) n = +e.key;
        if (n == null) return; e.preventDefault(); this.scene.setHover(null); if (this._set(clamp(n, 0, M))) this._emit('change'); this._wake();
      };
      this._focus = () => this._ringFit();
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _rebuild() {
      const v = this._raw || 0;
      this.scene = new Scene({ max: parseFloat(this.getAttribute('max')) || 5, value: v, color: this.getAttribute('color'), reduced: reducedQ ? reducedQ.matches : false });
      if (this._svg) this._svg.remove();
      this._svg = mount(this.scene.paint(), document); this._svg.setAttribute('aria-hidden', 'true'); this.shadowRoot.insertBefore(this._svg, this._ring); if (this.isConnected) this._ringFit();
    }
    _on(x) { return x > -8 && x < this.scene.width + 8; } // empty space beside the row does not rate
    _geom() { const b = this.getBoundingClientRect(), W = this.scene.width, s = Math.min(b.width / W, b.height / VH) || 1; return { s, x: b.left + (b.width - W * s) / 2, y: b.top + (b.height - VH * s) / 2, b }; }
    _ringFit() { const g = this._geom(), k = this._ring.style; k.left = f2(g.x - g.b.left - 3) + 'px'; k.top = f2(g.y - g.b.top - 3) + 'px'; k.width = f2(this.scene.width * g.s + 6) + 'px'; k.height = f2(VH * g.s + 6) + 'px'; }
    connectedCallback() {
      for (const k of ['max', 'value']) if (Object.prototype.hasOwnProperty.call(this, k)) { const v = this[k]; delete this[k]; this[k] = v; } // set before the script had loaded
      this.setAttribute('role', 'slider'); this._tab(); this._aria();
      for (const [n, f] of this._evts()) this.addEventListener(n, f);
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => this._ringFit()); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._wake();
    }
    _evts() { return [['pointerdown', this._down], ['pointermove', this._move], ['pointerup', this._up], ['pointercancel', this._cancel], ['lostpointercapture', this._cancel], ['pointerleave', this._leave], ['keydown', this._key], ['focus', this._focus]]; }
    disconnectedCallback() {
      this._connected = false; this._stop();
      for (const [n, f] of this._evts()) this.removeEventListener(n, f);
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis);
      if (this._ro) { this._ro.disconnect(); this._ro = null; } if (this._io) { this._io.disconnect(); this._io = null; }
      this._p = null; this._lm = null; this.scene.setPress(null); this.scene.setHover(null);
    }
    attributeChangedCallback(n) {
      if (n === 'max') { if (this.scene.max !== clamp(Math.round(parseFloat(this.getAttribute('max')) || 5), 3, 10)) this._rebuild(); }
      if (n === 'value' && !this._own) { const v = this._raw = parseFloat(this.getAttribute('value')) || 0; if (!this._p) this.scene.setValue(v, { jump: !this._ran }); }
      if (n === 'color') this.scene.setColor(this.getAttribute('color'));
      if (n === 'disabled' || n === 'readonly') { if (this._p) this._cancel(); this.scene.setHover(null); if (this._connected) this._tab(); }
      if (this._connected) this._aria();
      if (!this._ran) this.scene.paint();
      this._wake();
    }
    _tab() { if (this.hasAttribute('disabled')) { if (this.hasAttribute('tabindex')) { this._ti = this.getAttribute('tabindex'); this.removeAttribute('tabindex'); } } else if (!this.hasAttribute('tabindex')) this.setAttribute('tabindex', this._ti || '0'); }
    _aria() {
      const s = this.scene, S = (k, v) => { if (this.getAttribute(k) !== v) this.setAttribute(k, v); };
      const own = this.getAttribute('aria-label'); if (own == null || own === this._al || this.hasAttribute('label')) S('aria-label', this._al = this.getAttribute('label') || 'Rating'); S('aria-valuemin', '0'); S('aria-valuemax', String(s.max)); S('aria-valuenow', String(s.value)); S('aria-valuetext', s.value ? `${s.value} out of ${s.max}` : 'Not rated');
      for (const k of ['disabled', 'readonly']) if (this.hasAttribute(k)) S('aria-' + k, 'true'); else this.removeAttribute('aria-' + k);
    }
    _off() { return this.hasAttribute('disabled') || this.hasAttribute('readonly'); }
    _set(v) {
      this._raw = v; if (!this.scene.setValue(v, { jump: !(this._connected && this._ran) })) return false;
      this._own = true; this.setAttribute('value', String(this.scene.value)); this._own = false; this._aria(); if (!this._ran) this.scene.paint(); this._wake(); return true;
    }
    _emit(n) { this.dispatchEvent(new CustomEvent(n, { detail: { value: this.scene.value }, bubbles: true })); }
    get value() { return this.scene.value; }
    set value(v) { this._set(+v || 0); }
    get max() { return this.scene.max; }
    set max(v) { this.setAttribute('max', String(v)); }
    celebrate() { this.scene.celebrate(); this._wake(); }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) {
      this._raf = 0; this._ran = true; const dt = (now - this._last) / 1000; this._last = now;
      this.scene.update(dt); this.scene.paint();
      if (!this.scene.busy) return; // reduced motion: rest once settled
      this._raf = requestAnimationFrame(this._frame);
    }
  }
  BloomRatingElement.Scene = Scene;
  root.BloomRating = BloomRatingElement;
  if (!customElements.get('bloom-rating')) customElements.define('bloom-rating', BloomRatingElement);
})(typeof window !== 'undefined' ? window : globalThis);
