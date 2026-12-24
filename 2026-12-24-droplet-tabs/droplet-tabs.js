/*!
 * <droplet-tabs> — a bottom tab bar whose top edge is liquid. The active tab floats in it as a glossy ball;
 * pick another and the ball dives, swims under the surface pushing a wave ahead of it, and pops up with a splash.
 * Live SVG with a small water simulation. No dependencies, one file.
 *
 *   <script src="droplet-tabs.js"></script>
 *   <droplet-tabs items="home:Home, search:Search, heart:Saved, user:You" active="0" style="width:100%;height:90px"></droplet-tabs>
 *
 * Tap a tab, drag the ball along the bar, or use the arrow keys, Home and End.
 * Real tabs for assistive tech: role="tablist" with role="tab" buttons, aria-selected, one tab stop, visible focus ring.
 * Attributes: items="icon:Label, …" (2 to 6), active="0", label="Main" (name of the whole bar), badge="2,3" (tabs with a dot, counted from 0 like active)
 *   Built-in icons: home search heart bell user plus chat calendar bag play star settings
 * Properties: el.items (array of { icon, label }; icon is a built-in name or your own 24 x 24 stroke path data), el.active
 * Methods:    el.select(i)
 * Events:     "change" (detail.index, detail.label) — when the person picks a tab, not when you set it in code
 * CSS:        --droplet-color (ball), --droplet-bar, --droplet-icon (resting icons), --droplet-on (icon on the ball),
 *             --droplet-label, --droplet-focus-ring
 * Fills the width of its box; the top third of the height is room for the ball and splash. Honours prefers-reduced-motion.
 * The scene engine (DropletTabs.Scene) also runs in Node and returns SVG markup, for video export.
 */
(function (root) {
  'use strict';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const f2 = x => Math.round(x * 100) / 100;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ---- tiny retained tree: the same nodes serialize to a string (Node) or mount as live SVG (browser) ----
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  function h(tag, a = {}, kids = []) { return { tag, a: Object.assign({}, a), kids, el: null, text: null }; }
  function set(n, k, v) { if (typeof v === 'number') v = f2(v); if (n.a[k] === v) return; n.a[k] = v; if (n.el) n.el.setAttribute(k, v); }
  function setText(n, s) { if (n.text === s) return; n.text = s; if (n.el) n.el.textContent = s; }
  function toStr(n) { const at = Object.entries(n.a).map(([k, v]) => ` ${k}="${esc(v)}"`).join(''); return n.kids.length || n.text != null ? `<${n.tag}${at}>${n.text != null ? esc(n.text) : ''}${n.kids.map(toStr).join('')}</${n.tag}>` : `<${n.tag}${at}/>`; }
  function mount(n, doc) { const el = doc.createElementNS('http://www.w3.org/2000/svg', n.tag); for (const [k, v] of Object.entries(n.a)) el.setAttribute(k, v); if (n.text != null) el.textContent = n.text; n.kids.forEach(k => el.appendChild(mount(k, doc))); n.el = el; return el; }

  const circ = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  const ICONS = { // 24 x 24, drawn with a 2-unit round stroke
    home: 'M4 11L12 4.2L20 11V18.4A1.6 1.6 0 0 1 18.4 20H5.6A1.6 1.6 0 0 1 4 18.4ZM9.6 20V14.4H14.4V20',
    search: circ(10.6, 10.6, 6.2) + 'M15.3 15.3L20 20', heart: 'M12 20C5.4 15.4 3.4 12 3.4 9.1A4.6 4.6 0 0 1 12 6.9A4.6 4.6 0 0 1 20.6 9.1C20.6 12 18.6 15.4 12 20Z',
    bell: 'M6 16.6V11A6 6 0 0 1 18 11V16.6L19.6 18.2H4.4ZM10 21A2.2 2.2 0 0 0 14 21', user: circ(12, 8.2, 4) + 'M4.6 20C5 16.2 8 14.6 12 14.6C16 14.6 19 16.2 19.4 20',
    plus: 'M12 5V19M5 12H19', chat: 'M6 4.8H18A2.4 2.4 0 0 1 20.4 7.2V13.8A2.4 2.4 0 0 1 18 16.2H11.4L7 20V16.2H6A2.4 2.4 0 0 1 3.6 13.8V7.2A2.4 2.4 0 0 1 6 4.8Z',
    calendar: 'M6 5.6H18A2 2 0 0 1 20 7.6V18A2 2 0 0 1 18 20H6A2 2 0 0 1 4 18V7.6A2 2 0 0 1 6 5.6ZM4 10.4H20M8.4 3.6V7.2M15.6 3.6V7.2', bag: 'M5.4 8.4H18.6L19.6 20H4.4ZM8.6 8.4V7.4A3.4 3.4 0 0 1 15.4 7.4V8.4',
    play: 'M8 5.2L18.6 12L8 18.8Z', star: 'M12 3.8L14.5 9L20.2 9.7L16 13.6L17.1 19.3L12 16.5L6.9 19.3L8 13.6L3.8 9.7L9.5 9Z', settings: 'M4 7.4H11M17.4 7.4H20' + circ(14.2, 7.4, 2.6) + 'M4 16.6H6.6M13 16.6H20' + circ(9.8, 16.6, 2.6),
  };
  const iconPath = s => ICONS[s] || (typeof s === 'string' && /^\s*[Mm][-+0-9.,\sA-Za-z]*$/.test(s) ? s : circ(12, 12, 5));

  // geometry in drawing units: 90 tall, as wide as the box; the water line sits at TOP
  const VH = 90, TOP = 32, BOT = 88, CORNER = 20, CELL_MIN = 62, END = 53, R = 21, GAP = 5.5, STEP = 5;
  const REST = TOP - 3, DEEP = TOP + 29, ICON_Y = TOP + 28;
  const COLORS = { ball: '#EE5540', bar: '#211D3F', icon: '#A5A1C8', on: '#FFFFFF', label: '#FFFFFF', badge: '#FFC24B', edge: 'rgba(33,29,63,0.12)' };
  const DROPS = 12, LFS = 11.5;

  class Scene {
    constructor(opts = {}) {
      this.reduced = !!opts.reduced; this.colors = Object.assign({}, COLORS, opts.colors); this.r = rng(opts.seed || 5);
      this.font = opts.font || 'Inter, system-ui, sans-serif'; this.measure = opts.measure || (t => t.length * LFS * 0.6); this.bp = 0; this.swell = 0; this.t = 0; this.drag = null; this.press = -1;
      this.items = Scene.parse(opts.items || 'home:Home, search:Search, heart:Saved, user:You');
      this.active = clamp(Math.round(opts.active || 0), 0, this.items.length - 1); this.badges = new Set(opts.badges || []);
      this.tabs = this.items.map((_, i) => ({ wig: 0, wv: 0, pop: 0, pv: 0, lab: i === this.active ? 1 : 0, att: i === this.active ? 1 : 0, ix: 0, iy: 0, bd: this.badges.has(i) ? 1 : 0, pr: 0 }));
      this.drops = Array.from({ length: DROPS }, () => ({ on: false })); this.di = 0; this.armed = false;
      this.s = 0; this.sv = 0; this.x = 0; this.v = 0; this.y = []; this.vy = [];
      this.resize(opts.W || 360, opts.H || VH, true);
      this._build();
    }
    static parse(list) {
      const a = Array.isArray(list) ? list.map(o => ({ icon: o.icon || 'star', label: String(o.label || '') })) : String(list).split(',').map(s => { const k = s.indexOf(':'); return k < 0 ? { icon: s.trim(), label: s.trim() } : { icon: s.slice(0, k).trim(), label: s.slice(k + 1).trim() }; });
      const out = a.filter(o => o.icon || o.label).slice(0, 6); while (out.length < 2) out.push({ icon: 'star', label: '' }); return out;
    }
    resize(w, hh, first) { // pixels in; keeps the picture 90 units tall, or smaller when the tabs would not fit
      const n = this.items.length, u = Math.max(0.05, Math.min(hh / VH, w / (n * CELL_MIN + 12))), W = w / u;
      if (!first && Math.abs(W - this.W) < 0.01 && Math.abs(hh / u - this.H) < 0.01) return false;
      const rel = first ? null : (this.x - this.tx(0)) / Math.max(1, this.tx(n - 1) - this.tx(0));
      this.W = W; this.H = hh / u; this.u = u; this.pad = clamp((n * END - W / 2) / (n - 1), 6, W * 0.12); // the end tabs keep clear of the rounded corners
      this.x = rel == null ? this.tx(this.active) : lerp(this.tx(0), this.tx(n - 1), rel);
      const N = Math.max(8, Math.round((W - 2 * CORNER) / STEP)) + 1; this.N = N; this.dx = (W - 2 * CORNER) / (N - 1);
      this.y = Array.from({ length: N }, (_, i) => this._shape(CORNER + i * this.dx)); this.vy = new Array(N).fill(0); // settle at the new size
      this._seat(); return true;
    }
    _seat() { this.tabs.forEach((t, i) => { const on = i === this.active && this.s < 0.3; t.att = on ? 1 : 0; t.ix = on ? this.x : this.tx(i); t.iy = on ? lerp(REST, DEEP, this.s) : ICON_Y; }); }
    get cell() { return (this.W - this.pad * 2) / this.items.length; }
    tx(i) { return this.pad + this.cell * (i + 0.5); }
    nearest(x) { return clamp(Math.floor((x - this.pad) / this.cell), 0, this.items.length - 1); }
    _fit(L) { const max = this.cell - 6; if (this.measure(L) <= max) return L; let n = L.length; while (n > 1 && this.measure(L.slice(0, n).trim() + '…') > max) n--; return L.slice(0, n).trim() + '…'; }
    _edge(x) { return smooth((x - CORNER) / 9) * smooth((this.W - CORNER - x) / 9); } // the corners stay put
    _shape(x) { // how far the ball pushes the surface down (floating) or bulges it up (swimming)
      const d = Math.abs(x - this.x), s = this.s; let y = 0;
      if (d < 40) { // a round cradle a little wider than the ball, with soft shoulders
        const q = R + GAP, b = d < q - 2 ? REST - TOP + Math.sqrt(q * q - d * d) : 6.9 - (d - q + 2) * 2.4, k = 17, m = Math.max(0, k - Math.abs(b)) / k;
        y += (Math.max(0, b) + m * m * k * 0.25) * clamp(1 - s * 1.25, 0, 1.06);
      }
      return y * this._edge(x);
    }
    select(i, jump) {
      i = clamp(Math.round(i), 0, this.items.length - 1); const ch = i !== this.active; this.active = i;
      if (jump) { this.x = this.tx(i); this.v = 0; this.s = 0; this.sv = 0; this.tabs.forEach((t, k) => { t.lab = k === i ? 1 : 0; t.wig = t.wv = t.pop = t.pv = 0; }); this.y = this.y.map((_, k) => this._shape(CORNER + k * this.dx)); this.vy.fill(0); this.armed = false; this._seat(); }
      else if (ch) this.armed = true;
      return ch;
    }
    setDrag(x) { this.drag = x == null ? null : clamp(x, this.tx(0) - 6, this.tx(this.items.length - 1) + 6); if (x != null) this.armed = true; }
    setPress(i) { this.press = i == null ? -1 : i; }
    setBadges(list) { this.badges = new Set(list); if (!this.ran) this.tabs.forEach((t, i) => { t.bd = this.badges.has(i) ? 1 : 0; }); }
    _splash(x, vx, power) {
      for (let k = 0; k < 6; k++) { const d = k % 2 ? 1 : -1, wall = d < 0 ? x < 70 : x > this.W - 70, o = this.drops[this.di++ % DROPS]; Object.assign(o, { on: true, x: x + d * (R - 3 + this.r() * 5), y: TOP + 2, vx: d * (22 + this.r() * 46) * (wall ? 0.3 : 1) + vx * 0.06, vy: -(74 + this.r() * 62) * power, r: 1.7 + this.r() * 1.7, age: 0 }); }
    }
    update(dt) {
      dt = clamp(dt || 0, 0, 0.1); this.t += dt; this.ran = true; const red = this.reduced;
      const goal = this.drag != null ? this.drag : this.tx(this.active);
      let left = dt;
      while (left > 1e-6) {
        const q = Math.min(left, 1 / 240); left -= q;
        const far = Math.abs(goal - this.x), deep = red ? 0 : this.drag != null ? 0.95 : far > 9 ? 1 : 0;
        // it first goes under, then swims: the pull along the bar grows as the ball sinks
        const pull = red ? 1 : lerp(0.03, 1, smooth((this.s - 0.15) / 0.6)), k = (this.drag != null ? 420 : red ? 420 : 190) * (far < 9 ? 1 : pull), c = this.drag != null || red ? 41 : 25;
        const maxV = 1150 * Math.max(1, this.W / 520); this.v = clamp(this.v + (k * (goal - this.x) - c * this.v) * q, -maxV, maxV); this.x += this.v * q;
        const s0 = this.s; this.sv += (deep > this.s ? 620 * (deep - this.s) - 42 * this.sv : 280 * (deep - this.s) - 19 * this.sv) * q; this.s += this.sv * q;
        if (this.armed && s0 >= 0.42 && this.s < 0.42 && this.sv < 0) { // it breaks the surface
          this.armed = false; const t = this.tabs[this.active]; t.wv += 420; t.pv += 5.5; this._splash(this.x, this.v, clamp(-this.sv / 7, 0.55, 1.1));
        }
        this.swell += (8 * smooth((this.s - 0.45) / 0.4) * clamp(Math.abs(this.v) / 420, 0, 1) - this.swell) * (1 - Math.exp(-22 * q)); // the hump of water it pushes along
        const N = this.N, y = this.y, vy = this.vy, K = 210, D = 11, rise = clamp(-this.sv / 3, 0, 1), C = red ? 0 : 9000 / (this.dx * this.dx), SH = this._sh || (this._sh = []);
        for (let i = 0; i < N; i++) SH[i] = this._shape(CORNER + i * this.dx);
        // ripples run freely along the bar, but the water right under the ball settles quickly
        for (let i = 1; i < N - 1; i++) { const nb = Math.max(0, 1 - Math.abs(CORNER + i * this.dx - this.x) / 46); vy[i] += ((K + 900 * rise * nb) * (SH[i] - y[i]) + C * (y[i - 1] - SH[i - 1] + y[i + 1] - SH[i + 1] - 2 * (y[i] - SH[i])) - (D + (20 + 28 * rise) * nb) * vy[i]) * q; }
        if (red) { for (let i = 0; i < N; i++) { y[i] = SH[i]; vy[i] = 0; } } else for (let i = 1; i < N - 1; i++) y[i] += vy[i] * q;
        for (const o of this.drops) if (o.on) {
          o.age += q; o.vy += 560 * q; o.x += o.vx * q; o.y += o.vy * q;
          if (o.vy > 0) { const i = Math.round((o.x - CORNER) / this.dx); const sy = TOP + (y[clamp(i, 0, N - 1)] || 0); if (o.x < CORNER || o.x > this.W - CORNER ? o.y > TOP + 12 : o.y > sy + o.r) { if (i > 1 && i < N - 2) { vy[i] += o.r * 16; vy[i - 1] += o.r * 9; vy[i + 1] += o.r * 9; } o.on = false; } }
        }
        this.bp += ((this.press === this.active ? 1 : 0) - this.bp) * (1 - Math.exp(-28 * q));
        this.tabs.forEach((t, i) => {
          t.wv += (-330 * t.wig - 13 * t.wv) * q; t.wig += t.wv * q; t.pv += (-300 * t.pop - 15 * t.pv) * q; t.pop += t.pv * q;
          t.pr += ((this.press === i ? 1 : 0) - t.pr) * (1 - Math.exp(-28 * q));
          t.bd += ((this.badges.has(i) ? 1 : 0) - t.bd) * (1 - Math.exp(-14 * q));
          const on = i === this.active && this.drag == null && Math.abs(this.x - this.tx(i)) < 12 ? clamp(1 - this.s * 2.2, 0, 1) : 0;
// the icon rides on the ball while the ball is under it, and drifts back to its place when the ball has gone
          const by = lerp(REST, DEEP, this.s), dist = Math.abs(this.x - this.tx(i)), up = dist < 14 && ((i === this.active && this.drag == null) || (t.att > 0.5 && this.s < 0.62)) ? 1 : 0;
          t.att += (up - t.att) * (1 - Math.exp(-(up ? 30 : 24) * q)); const e = up ? 1 - Math.exp(-lerp(18, 700, t.att * t.att * t.att) * q) : 1 - Math.exp(-(red ? 40 : 15) * q), gx = up ? this.x : this.tx(i), gy = up ? by : ICON_Y; t.ix += (gx - t.ix) * e; t.iy += (gy - t.iy) * e;
          t.lab += (on - t.lab) * (1 - Math.exp(-(on > t.lab ? 13 : 26) * q));
        });
        if (red) { this.tabs.forEach(t => { t.wig = t.pop = t.wv = t.pv = 0; }); this.drops.forEach(o => { o.on = false; }); }
      }
    }
    get busy() {
      const goal = this.drag != null ? this.drag : this.tx(this.active);
      if (Math.abs(goal - this.x) > 0.02 || Math.abs(this.v) > 0.05 || Math.abs(this.s - (this.drag != null && !this.reduced ? 0.95 : 0)) > 0.0008 || Math.abs(this.sv) > 0.004 || this.drops.some(o => o.on)) return true;
      if (this.tabs.some((t, i) => Math.abs(t.wig) > 0.05 || Math.abs(t.wv) > 0.5 || Math.abs(t.pop) + Math.abs(t.pv) * 0.1 > 0.002 || Math.abs(t.pr - (this.press === i ? 1 : 0)) > 0.005 || Math.abs(t.bd - (this.badges.has(i) ? 1 : 0)) > 0.005 || (t.lab > 0.004 && t.lab < 0.996) || (t.att > 0.004 && t.att < 0.996) || (t.att < 0.5 && Math.abs(t.iy - ICON_Y) + Math.abs(t.ix - this.tx(i)) > 0.05))) return true;
      if (this.swell > 0.02 || this.bp > 0.005 && this.press !== this.active) return true;
      for (let i = 1; i < this.N - 1; i++) if (Math.abs(this.vy[i]) > 0.12) return true;
      return false;
    }
    _build() {
      const C = this.colors, st = o => Object.entries(o).map(([k, v]) => `${k}:${v}`).join(';');
      this.id = 'dt' + (Scene.uid = (Scene.uid || 0) + 1);
      const defs = h('defs', {}, [
        h('radialGradient', { id: this.id + 'g', cx: '38%', cy: '26%', r: '80%' }, [h('stop', { offset: '0%', 'stop-color': '#fff', 'stop-opacity': 0.42 }), h('stop', { offset: '45%', 'stop-color': '#fff', 'stop-opacity': 0.06 }), h('stop', { offset: '100%', 'stop-color': '#3a0018', 'stop-opacity': 0.24 })]),
        h('linearGradient', { id: this.id + 'b', x1: 0, y1: 0, x2: 0, y2: 1 }, [h('stop', { offset: '0%', 'stop-color': '#fff', 'stop-opacity': 0.09 }), h('stop', { offset: '60%', 'stop-color': '#fff', 'stop-opacity': 0 })]),
      ]);
      this.bar = h('path', { style: st({ fill: C.bar, stroke: C.edge }), 'stroke-width': 1 }); this.barHi = h('path', { fill: `url(#${this.id}b)` });
      this.ballA = h('circle', { r: R, style: st({ fill: C.ball }) }); this.ballB = h('circle', { r: R, fill: `url(#${this.id}g)` });
      this.shine = h('ellipse', { cx: -7, cy: -11.5, rx: 6.4, ry: 3.4, fill: '#fff', opacity: 0.5, transform: 'rotate(-28 -7 -11.5)' });
      this.ball = h('g', {}, [this.ballA, this.ballB, this.shine]);
      this.dn = this.drops.map(() => h('ellipse', { style: st({ fill: C.bar }), opacity: 0 }));
      this.tn = this.items.map((it) => {
        const d = iconPath(it.icon), base = { d, fill: 'none', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, o = {};
        o.off = h('path', Object.assign({ style: st({ stroke: C.icon }) }, base)); o.on = h('path', Object.assign({ style: st({ stroke: C.on }) }, base));
        o.badge = h('circle', { cx: 19, cy: 5, r: 4.2, 'stroke-width': 1.6, style: st({ fill: C.badge, stroke: C.bar }) });
        o.icon = h('g', {}, [o.off, o.on, o.badge]);
        o.label = h('text', { 'text-anchor': 'middle', 'font-size': LFS, 'font-weight': 600, 'font-family': this.font, style: st({ fill: C.label }) }); o.lg = h('g', {}, [o.label]);
        return o;
      });
      this.root = h('svg', { xmlns: 'http://www.w3.org/2000/svg', width: '100%', height: '100%', preserveAspectRatio: 'xMidYMid meet' }, [defs, h('g', {}, [])]);
      this.wrap = this.root.kids[1]; this.wrap.kids = [...this.dn, this.bar, this.barHi, ...this.tn.map(o => o.lg), this.ball, ...this.tn.map(o => o.icon)];
    }
    paint() {
      const W = this.W, sw = this.swell, y = sw > 0.02 ? this.y.map((v, i) => { const x = CORNER + i * this.dx, d = x - this.x; return v - sw * Math.exp(-(d * d) / 700) * this._edge(x); }) : this.y, N = this.N, red = this.reduced;
      set(this.root, 'viewBox', `0 0 ${f2(W)} ${f2(this.H)}`); set(this.wrap, 'transform', `translate(0 ${f2((this.H - VH) / 2)})`);
      // the bar: rounded corners, and a liquid top edge drawn as one smooth curve through the simulated heights
      let d = `M0 ${TOP + CORNER}A${CORNER} ${CORNER} 0 0 1 ${CORNER} ${TOP}`;
      for (let i = 1; i < N - 1; i++) { const x = CORNER + i * this.dx, nx = x + this.dx; d += `Q${f2(x)} ${f2(TOP + y[i])} ${f2((x + nx) / 2)} ${f2(TOP + (y[i] + y[i + 1]) / 2)}`; }
      d += `L${f2(W - CORNER)} ${TOP}A${CORNER} ${CORNER} 0 0 1 ${f2(W)} ${TOP + CORNER}V${BOT - CORNER}A${CORNER} ${CORNER} 0 0 1 ${f2(W - CORNER)} ${BOT}H${CORNER}A${CORNER} ${CORNER} 0 0 1 0 ${BOT - CORNER}Z`;
      set(this.bar, 'd', d); set(this.barHi, 'd', d);
      const s = this.s, by = lerp(REST, DEEP, s), sp = red ? 0 : clamp(Math.abs(this.v) / 1700, 0, 0.42), rise = red ? 0 : clamp(-this.sv * 0.016, -0.12, 0.16);
      const scale = lerp(1, 0.6, clamp(s, 0, 1)) * (1 - 0.07 * this.bp), sx = scale * (1 + sp - rise), sy = scale * (1 - sp * 0.55 + rise);
      set(this.ball, 'transform', `translate(${f2(this.x)} ${f2(by)}) scale(${f2(sx)} ${f2(sy)})`); set(this.shine, 'opacity', f2(0.5 * (1 - clamp(s, 0, 1) * 0.8)));
      this.tn.forEach((o, i) => {
        const t = this.tabs[i], cx = this.tx(i), dist = Math.abs(this.x - cx), near = 1 - smooth((dist - 3) / 20), lift = t.att;
        const iy = t.iy, ix = t.ix, lit = Math.max(near * smooth(s * 3), lift), sc = (1 + t.pop) * (1 - 0.1 * t.pr) * lerp(1, 0.96, lift);
        set(o.icon, 'transform', `translate(${f2(ix)} ${f2(iy)}) rotate(${f2(t.wig)}) scale(${f2(sc)}) translate(-12 -12)`);
        set(o.on, 'opacity', f2(lit)); set(o.off, 'opacity', f2(1 - lit)); set(o.badge, 'transform', `translate(${f2(19 * (1 - t.bd))} ${f2(5 * (1 - t.bd))}) scale(${f2(t.bd)})`); set(o.badge, 'opacity', t.bd > 0.01 ? 1 : 0);
        setText(o.label, this._fit(this.items[i].label));
        set(o.label, 'x', cx); set(o.label, 'y', f2(BOT - 13 + (1 - t.lab) * 8)); set(o.lg, 'opacity', f2(smooth(t.lab)));
      });
      this.drops.forEach((o, i) => { const n = this.dn[i]; if (!o.on) { set(n, 'opacity', 0); return; } const st = clamp(Math.abs(o.vy) / 420, 0, 0.35); set(n, 'opacity', f2(1 - smooth((o.y - TOP - 3) / 8))); set(n, 'cx', o.x); set(n, 'cy', o.y); set(n, 'rx', o.r * (1 - st * 0.5)); set(n, 'ry', o.r * (1 + st)); });
      return this.root;
    }
    svg() { return toStr(this.paint()); }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, ICONS, VH };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const VARS = { ball: `var(--droplet-color,${COLORS.ball})`, bar: `var(--droplet-bar,${COLORS.bar})`, icon: `var(--droplet-icon,${COLORS.icon})`, on: `var(--droplet-on,${COLORS.on})`, label: `var(--droplet-label,${COLORS.label})`, badge: `var(--droplet-badge,${COLORS.badge})`, edge: `var(--droplet-edge,${COLORS.edge})` };

  let ruler = null;

  class DropletTabsElement extends HTMLElement {
    static get observedAttributes() { return ['items', 'active', 'badge', 'label']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block;position:relative;width:100%;height:90px;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}svg{position:absolute;inset:0;display:block;overflow:visible;pointer-events:none}button{position:absolute;margin:0;padding:0;border:0;background:none;cursor:pointer;outline:none;border-radius:16px;touch-action:pan-y;-webkit-tap-highlight-color:transparent}button:focus-visible{box-shadow:inset 0 0 0 2px var(--droplet-focus-ring,#FFC24B),inset 0 0 0 4px rgba(20,16,44,.75)}</style><div part="tabs"></div>';
      this._box = this.shadowRoot.querySelector('div'); this._raf = 0; this._visible = true; this._ran = false; this._p = null; this._skip = false;
      this._rebuild();
      this._frame = this._frame.bind(this);
      const X = e => (e.clientX - this.getBoundingClientRect().left) / this.scene.u;
      this._down = e => {
        if (e.button > 0 || this._p) return; this._skip = false; const i = this._btns.indexOf(e.composedPath()[0]); if (i < 0) return;
        this._p = { id: e.pointerId, x0: e.clientX, x: X(e), moved: false }; this.scene.setPress(i); window.addEventListener('pointerup', this._up); this._wake();
      };
      this._move = e => {
        const p = this._p; if (!p || e.pointerId !== p.id) return; if (e.pointerType === 'mouse' && !e.buttons) { this._cancel(); return; }
        if (!p.moved && Math.abs(e.clientX - p.x0) > 8) { p.moved = true; this.scene.setPress(null); try { this.setPointerCapture(p.id); } catch (_) { /* not capturable */ } }
        if (p.moved) { this.scene.setDrag(X(e)); this._wake(); }
      };
      this._up = e => {
        const p = this._p; if (!p || e.pointerId !== p.id) return; this._p = null; window.removeEventListener('pointerup', this._up); this.scene.setPress(null);
        if (p.moved) { this._skip = true; this.scene.setDrag(null); this._pick(this.scene.nearest(X(e)), true); }
        this._wake();
      };
      this._cancel = () => { if (!this._p) return; this._p = null; window.removeEventListener('pointerup', this._up); this.scene.setPress(null); this.scene.setDrag(null); this._wake(); };
      this._lost = e => { if (e.composedPath()[0] === this) this._cancel(); }; // a touch first belongs to the button; handing it over to the bar is not the end of the drag
      this._click = e => { const i = this._btns.indexOf(e.composedPath()[0]); if (i < 0) return; if (this._skip && e.detail) { this._skip = false; return; } this._pick(i, true); };
      this._key = e => {
        if (e.altKey || e.ctrlKey || e.metaKey) return; const n = this.scene.items.length, a = this.scene.active; let i = null;
        if (e.key === 'ArrowRight') i = (a + 1) % n; else if (e.key === 'ArrowLeft') i = (a + n - 1) % n; else if (e.key === 'Home') i = 0; else if (e.key === 'End') i = n - 1;
        if (i == null) return; e.preventDefault(); this._pick(i, true); this._btns[i].focus();
      };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _opts(items) {
      const a = parseFloat(this.getAttribute('active'));
      return { items, active: isNaN(a) ? (this.scene ? this.scene.active : 0) : a, badges: this._badges(), colors: VARS, font: 'inherit', measure: this._measure(), reduced: reducedQ ? reducedQ.matches : false, W: this.clientWidth || 360, H: this.clientHeight || VH };
    }
    _measure() { ruler = ruler || document.createElement('canvas').getContext('2d'); if (!ruler) return null; return s => { ruler.font = `600 11.5px ${(this.isConnected && getComputedStyle(this).fontFamily) || 'sans-serif'}`; return ruler.measureText(s).width; }; }
    _badges() { return (this.getAttribute('badge') || '').split(',').map(s => s.trim()).filter(Boolean).map(Number).filter(n => !isNaN(n)); }
    _rebuild(items) {
      this.scene = new Scene(this._opts(items || this._items || this.getAttribute('items')));
      if (this._svg) this._svg.remove(); this._svg = mount(this.scene.paint(), document); this._svg.setAttribute('aria-hidden', 'true'); this.shadowRoot.insertBefore(this._svg, this._box);
      const had = this._btns && this._btns.includes(this.shadowRoot.activeElement); this._box.textContent = ''; this._btns = this.scene.items.map(it => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-label', it.label || it.icon); this._box.appendChild(b); return b; });
      this._place(); this._aria(); if (had) this._btns[this.scene.active].focus();
    }
    _place() { // the real buttons sit over the drawing
      const s = this.scene, u = s.u, c = s.cell, top = (s.H - VH) / 2;
      this._btns.forEach((b, i) => { const k = b.style; k.left = f2((s.pad + c * i + 2) * u) + 'px'; k.width = f2((c - 4) * u) + 'px'; k.top = f2((top + 6) * u) + 'px'; k.height = f2((BOT - 9) * u) + 'px'; });
    }
    connectedCallback() {
      for (const k of ['items', 'active']) if (Object.prototype.hasOwnProperty.call(this, k)) { const v = this[k]; delete this[k]; this[k] = v; } // set before the script had loaded
      this._aria();
      for (const [n, f] of this._evts()) this.addEventListener(n, f);
      this._box.addEventListener('click', this._click);
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => this._fit()); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._fit(); this.scene.paint(); this._wake();
    }
    _evts() { return [['pointerdown', this._down], ['pointermove', this._move], ['pointerup', this._up], ['pointercancel', this._cancel], ['lostpointercapture', this._lost], ['keydown', this._key]]; }
    _fit() { const w = this.clientWidth, hh = this.clientHeight; if (w && hh && this.scene.resize(w, hh)) { this._place(); this.scene.paint(); this._wake(); } }
    disconnectedCallback() {
      this._connected = false; this._stop(); this._cancel();
      for (const [n, f] of this._evts()) this.removeEventListener(n, f);
      this._box.removeEventListener('click', this._click);
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis);
      if (this._ro) { this._ro.disconnect(); this._ro = null; } if (this._io) { this._io.disconnect(); this._io = null; }
    }
    attributeChangedCallback(n, o, v) {
      if (o === v) return;
      if (n === 'items') { this._items = null; this._rebuild(); }
      if (n === 'active' && !this._own) this._go(parseFloat(v) || 0);
      if (n === 'badge') this.scene.setBadges(this._badges());
      this._aria(); if (!this._ran) this.scene.paint(); this._wake();
    }
    _go(i) { return this.scene.select(i, !(this._connected && this._ran)); }
    _pick(i, user) {
      const ch = this._go(i); this._own = true; this.setAttribute('active', String(this.scene.active)); this._own = false; this._aria(); if (!this._ran) this.scene.paint(); this._wake();
      if (ch && user) this.dispatchEvent(new CustomEvent('change', { detail: { index: this.scene.active, label: this.scene.items[this.scene.active].label }, bubbles: true }));
    }
    _aria() {
      this._box.setAttribute('role', 'tablist'); this._box.setAttribute('aria-label', this.getAttribute('label') || 'Main');
      this._btns.forEach((b, i) => { const on = i === this.scene.active; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; b.setAttribute('aria-label', (this.scene.items[i].label || this.scene.items[i].icon) + (this.scene.badges.has(i) ? ', new' : '')); });
    }
    get active() { return this.scene.active; }
    set active(i) { this._pick(i, false); }
    get items() { return this.scene.items.map(o => ({ icon: o.icon, label: o.label })); }
    set items(a) { this._items = a; this._rebuild(a); this._wake(); }
    select(i) { this._pick(i, false); }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) {
      this._raf = 0; this._ran = true; const dt = (now - this._last) / 1000; this._last = now;
      this.scene.update(dt); this.scene.paint();
      if (!this.scene.busy) return; // still water: nothing runs until the next touch
      this._raf = requestAnimationFrame(this._frame);
    }
  }
  DropletTabsElement.Scene = Scene;
  root.DropletTabs = DropletTabsElement;
  if (!customElements.get('droplet-tabs')) customElements.define('droplet-tabs', DropletTabsElement);
})(typeof window !== 'undefined' ? window : globalThis);
