/*!
 * <silk-ribbons> — abstract silk ribbons that drift, twist and catch the light. Canvas 2D, no dependencies, one file.
 *
 *   <script src="silk-ribbons.js"></script>
 *   <silk-ribbons theme="ink" style="width:100%;height:360px"></silk-ribbons>
 *
 * The ribbons loop seamlessly every `period` seconds (default 12), so they make a calm hero, splash screen,
 * login or music-player background. Move the pointer through them and they part around it; tap for a gust
 * that sends a wave down every ribbon.
 * Attributes: theme="ink|paper|aurora", ribbons="7" (3–12), speed="1" (0–4, 0 = still), interactive="false"
 * Properties: el.theme
 * Methods:    el.gust(x, y)   (x, y from 0 to 1 across the box; default: the middle)
 * Events:     "gust" (detail.x, detail.y), for taps and el.gust()
 * Fills its box at any shape: the ribbons run along the box's long diagonal. Honours prefers-reduced-motion
 * (a still composition that ignores the pointer and only moves when tapped, briefly and softly).
 * The scene engine (SilkRibbons.Scene) also runs in Node with @napi-rs/canvas, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const approach = (c, t, r, dt) => c + (t - c) * (1 - Math.exp(-r * dt));
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // Each theme: background stops, ribbon colours (front, back) and the sheen colour.
  const THEMES = {
    ink:    { bg: ['#17131A', '#0C0A0E'], glow: '#3A1A16', ribbons: [['#E8452C', '#9C2414'], ['#F3E6CF', '#B9A88C'], ['#D9A441', '#8E6620'], ['#E8452C', '#9C2414'], ['#5E5A66', '#35323B']], sheen: '#FFF4E2', grain: 0.06 },
    paper:  { bg: ['#F6F0E4', '#E9E0CE'], glow: '#FFFFFF', ribbons: [['#1F2A44', '#0E1526'], ['#E2553A', '#A3301B'], ['#C9B48E', '#94805C'], ['#3D5A80', '#223652'], ['#1F2A44', '#0E1526']], sheen: '#FFFFFF', grain: 0.05 },
    aurora: { bg: ['#0B1530', '#050A1A'], glow: '#123D4A', ribbons: [['#3FE0C5', '#13806F'], ['#8C6CFF', '#4A2FB0'], ['#7CF29A', '#2D9A4C'], ['#3FE0C5', '#13806F'], ['#E06CFF', '#8E2DAF']], sheen: '#EAFBFF', grain: 0.05 },
  };
  const SEG = 120; // points along each ribbon
  const GUST_LIFE = 3.2;
  // a theme as plain rgb arrays, so cross-fades can blend from wherever the last fade had got to
  const palette = name => { const T = THEMES[name]; return { bg: T.bg.map(hex), glow: hex(T.glow), ribbons: T.ribbons.map(p => p.map(hex)), sheen: hex(T.sheen), grain: T.grain }; };
  const blend = (a, b, k) => ({ bg: [mix(a.bg[0], b.bg[0], k), mix(a.bg[1], b.bg[1], k)], glow: mix(a.glow, b.glow, k), ribbons: a.ribbons.map((p, i) => [mix(p[0], b.ribbons[i][0], k), mix(p[1], b.ribbons[i][1], k)]), sheen: mix(a.sheen, b.sheen, k), grain: lerp(a.grain, b.grain, k) });

  class Scene {
    constructor(opts = {}) {
      this.make = opts.makeCanvas;
      this.setTheme(opts.theme);
      this.count = clamp(Math.round(opts.ribbons ?? 7), 3, 12);
      this.period = opts.period ?? 12; this.speed = opts.speed ?? 1;
      this.reduced = !!opts.reduced;
      this.seed = opts.seed ?? 3;
      this.t = opts.t0 ?? 0; this.W = 0; this.H = 0; this.dpr = 1;
      this.ptr = null; this.ptrK = 0; this.ptrS = [0, 0]; this.gusts = []; this.themeK = 1;
      this._ribbons();
    }
    // cross-fades from the colours on screen now (even mid-fade); instant=true switches at once
    setTheme(name, instant) {
      const n = THEMES[name] ? name : 'ink'; if (n === this.theme) return;
      this._from = this.theme && !instant ? this._pal() : null; this.theme = n; this._to = palette(n); this.themeK = this._from ? 0 : 1;
    }
    _pal() { return this._from && this.themeK < 1 ? blend(this._from, this._to, this.themeK) : this._to; }
    setCount(n) { n = clamp(Math.round(n) || 7, 3, 12); if (n !== this.count) { this.count = n; this._ribbons(); } }
    _ribbons() {
      const r = rng(this.seed); this.rb = [];
      const spread = Math.min(0.62, 0.2 + 0.07 * (this.count - 1)); // a few ribbons gather mid-box instead of hugging the edges
      for (let i = 0; i < this.count; i++) {
        // integer harmonics of the loop period keep the motion perfectly seamless
        this.rb.push({
          v: lerp(-spread, spread, i / (this.count - 1)) + (r() - 0.5) * 0.12,
          c: i % 5, w: 0.05 + r() * 0.05,
          a1: 0.09 + r() * 0.07, k1: 0.6 + r() * 0.8, n1: 1 + (r() * 2 | 0), p1: r() * TAU,
          a2: 0.03 + r() * 0.03, k2: 1.6 + r() * 1.4, n2: 2 + (r() * 2 | 0), p2: r() * TAU,
          tw: 1 + r() * 1.6, tn: 1 + (r() * 2 | 0), tp: r() * TAU,
          drift: (r() < 0.5 ? -1 : 1) * (1 + (r() * 2 | 0)),
        });
      }
      // a fixed, interleaved stacking order: re-sorting over time made ribbons pop in front of each other
      this.order = this.rb.map((x, i) => i).sort((a, b) => Math.sin(this.rb[a].p1) - Math.sin(this.rb[b].p1));
    }
    resize(W, H, dpr = 1) {
      W = Math.max(1, Math.round(W)); H = Math.max(1, Math.round(H));
      if (W === this.W && H === this.H && dpr === this.dpr) return false;
      this.W = W; this.H = H; this.dpr = dpr;
      // ribbons run along the long diagonal; steeper in tall boxes
      this.ang = -Math.atan2(H, W) * 0.62;
      const s = Math.sin(this.ang), c = Math.cos(this.ang);
      this.margin = 0.2 * Math.min(W, H);                                     // the tapered ends live out here
      this.len = Math.abs(W * c) + Math.abs(H * s) + 2 * this.margin;        // along the ribbons
      this.cross = Math.abs(W * s) + Math.abs(H * c);                        // across the ribbons
      return true;
    }
    // map a box point (px) into the ribbon frame: u along (0..1), v across (-0.5..0.5 of cross)
    toField(x, y) {
      const dx = x - this.W / 2, dy = y - this.H / 2, s = Math.sin(-this.ang), c = Math.cos(-this.ang);
      return [(dx * c - dy * s) / this.len + 0.5, (dx * s + dy * c) / this.cross];
    }
    setPointer(x, y) { this.ptr = this.toField(x, y); if (this.ptrK < 0.01) this.ptrS = this.ptr.slice(); }
    clearPointer() { this.ptr = null; }
    gust(x, y) {
      if (!this.W) return;
      const [u, v] = this.toField(x ?? this.W / 2, y ?? this.H / 2); this.gusts.push({ u, v, age: 0, amp: this.reduced ? 0.35 : 1, fade: 1 });
      const live = this.gusts.filter(g => !g.out); if (live.length > 5) live[0].out = true; // the oldest fades out quickly, no snap
      if (this.gusts.length > 12) this.gusts.shift();
    }

    update(dt) {
      dt = clamp(dt, 0, 0.1);
      if (!this.reduced) this.t += dt * this.speed;
      this.ptrK = approach(this.ptrK, this.ptr ? 1 : 0, 4, dt);
      if (this.ptr) { this.ptrS[0] = approach(this.ptrS[0], this.ptr[0], 9, dt); this.ptrS[1] = approach(this.ptrS[1], this.ptr[1], 9, dt); }
      this.gusts.forEach(g => { g.age += dt; if (g.out) g.fade = Math.max(0, g.fade - dt / 0.35); }); this.gusts = this.gusts.filter(g => g.age < GUST_LIFE && g.fade > 0);
      this.themeK = approach(this.themeK, 1, 3, dt); if (this.themeK > 0.999) this.themeK = 1;
    }
    get busy() { return this.gusts.length > 0 || Math.abs(this.ptrK - (this.ptr ? 1 : 0)) > 0.01 || this.themeK < 1; }

    // spine of ribbon i at u (0..1) in field units: returns [x along, y across] in px of the rotated frame
    _spine(rb, u, w) {
      const T = (this.t / this.period) * TAU, L = this.len, C = this.cross;
      let v = rb.v * 0.5 + rb.a1 * Math.sin(u * TAU * rb.k1 + T * rb.n1 + rb.p1) + rb.a2 * Math.sin(u * TAU * rb.k2 - T * rb.n2 + rb.p2);
      v += 0.04 * Math.sin(T * rb.drift + rb.p2); // whole ribbon breathes across the field
      // pointer: ribbons part around it
      if (this.ptrK > 0.001) {
        const du = (u - this.ptrS[0]) * L / C, dv = v - this.ptrS[1], d2 = du * du + dv * dv, f = Math.exp(-d2 / 0.018);
        v += (dv / Math.sqrt(dv * dv + 0.0036)) * f * 0.085 * this.ptrK; // smooth through zero, so no kinks
      }
      // gusts: a wave that travels outward along each ribbon from the tap; eased in and out so nothing snaps
      for (const g of this.gusts) {
        const d = Math.abs(u - g.u) * L / C, front = g.age * 0.9;
        const env = smooth(0, 0.3, g.age) * (1 - smooth(GUST_LIFE - 0.9, GUST_LIFE, g.age)) * smooth(0, 1, g.fade) * Math.exp(-g.age * 0.9) * g.amp;
        v += env * 0.075 * Math.exp(-Math.pow((d - front) / 0.18, 2)) * Math.sin((d - front) * 14) * Math.exp(-Math.abs(rb.v * 0.5 - g.v) * 2);
      }
      return [(u - 0.5) * L, v * C];
    }

    draw(ctx) {
      if (!this.W) return;
      const W = this.W, H = this.H, P = this._pal();
      // background
      const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
      g.addColorStop(0, rgb(P.bg[0])); g.addColorStop(1, rgb(P.bg[1]));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const rg = ctx.createRadialGradient(W * 0.3, H * 0.25, 0, W * 0.3, H * 0.25, Math.hypot(W, H) * 0.6);
      rg.addColorStop(0, rgb(P.glow, 0.55)); rg.addColorStop(1, rgb(P.glow, 0));
      ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
      // ribbons
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(this.ang);
      const T = (this.t / this.period) * TAU, base = Math.min(W, H), L = this.len, mu = 0.75 * this.margin / L, sheen = P.sheen;
      const shade = (c, facing, slope) => { const l = clamp(0.62 + 0.3 * facing - slope * 0.5, 0.25, 1.15); return rgb(l > 1 ? mix(c, sheen, (l - 1) * 2.2) : mix([0, 0, 0], c, l)); };
      const pts = this._pts || (this._pts = Array.from({ length: SEG + 1 }, () => ({}))), xs = this._xs || (this._xs = []);
      for (const i of this.order) {
        const rb = this.rb[i], [front, back] = P.ribbons[rb.c];
        for (let s = 0; s <= SEG; s++) {
          const u = s / SEG, [x, y] = this._spine(rb, u), p = pts[s];
          const taper = smooth(0, mu, u) * smooth(0, mu, 1 - u); // only off-screen: the ends sit in the margin
          const twist = Math.cos(u * TAU * rb.tw + T * rb.tn + rb.tp); // -1..1: which face shows, and how wide
          p.x = x; p.y = y; p.o = u; p.w = rb.w * base * taper * (0.12 + 0.88 * Math.abs(twist)); p.tw = twist;
        }
        for (let s = 0; s <= SEG; s++) {
          const a = pts[Math.max(0, s - 1)], b = pts[Math.min(SEG, s + 1)], nx = -(b.y - a.y), ny = b.x - a.x, nl = Math.hypot(nx, ny) || 1, p = pts[s];
          p.nx = nx / nl * p.w / 2; p.ny = ny / nl * p.w / 2; p.slope = (b.y - a.y) / (Math.abs(b.x - a.x) + 1e-3);
        }
        // split the ribbon at each flip (where the twist crosses zero) so the change of face is a crisp fold cut
        // straight across the ribbon; each piece is ONE outline shaded by a gradient along its length
        // (x in this frame is linear in u), so there are no seams between segments
        const hi = ctx.createLinearGradient(-L / 2, 0, L / 2, 0), cuts = [0]; // cut k sits just before vertex cuts[k]
        let hiMax = 0, nc = 0;
        for (let s = 0; s <= SEG; s++) {
          const p = pts[s], f = Math.pow(Math.abs(p.tw), 10); hiMax = Math.max(hiMax, f);
          hi.addColorStop(s / SEG, rgb(sheen, f < 0.03 ? 0 : 0.4 * f));
          if (s > 0 && (pts[s - 1].tw >= 0) !== (p.tw >= 0)) {
            const q = pts[s - 1], z = q.tw / (q.tw - p.tw), x = xs[nc] || (xs[nc] = {});
            x.x = lerp(q.x, p.x, z); x.y = lerp(q.y, p.y, z); x.nx = lerp(q.nx, p.nx, z); x.ny = lerp(q.ny, p.ny, z);
            x.slope = lerp(q.slope, p.slope, z); x.tw = 0; x.o = (s - 1 + z) / SEG; cuts.push(s); nc++;
          }
        }
        cuts.push(SEG + 1);
        for (let c = 0; c + 1 < cuts.length; c++) {
          const piece = this._piece || (this._piece = []); piece.length = 0;
          if (c > 0) piece.push(xs[c - 1]);
          for (let s = cuts[c]; s < cuts[c + 1]; s++) piece.push(pts[s]);
          if (c + 2 < cuts.length) piece.push(xs[c]);
          const col = pts[cuts[c] <= SEG ? cuts[c] : SEG].tw >= 0 ? front : back, grad = ctx.createLinearGradient(-L / 2, 0, L / 2, 0);
          for (const p of piece) grad.addColorStop(p.o, shade(col, Math.abs(p.tw), p.slope));
          ctx.beginPath(); ctx.moveTo(piece[0].x + piece[0].nx, piece[0].y + piece[0].ny);
          for (let k = 1; k < piece.length; k++) ctx.lineTo(piece[k].x + piece[k].nx, piece[k].y + piece[k].ny);
          for (let k = piece.length - 1; k >= 0; k--) ctx.lineTo(piece[k].x - piece[k].nx, piece[k].y - piece[k].ny);
          ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
        }
        // a silky highlight band that slides along the face turned to the light
        if (hiMax > 0.04) { // two stacked bands (soft halo + core) give the sheen feathered edges
          ctx.fillStyle = hi;
          for (const [k0, k1, al] of [[0.1, 0.62, 0.45], [0.24, 0.48, 1]]) {
            ctx.globalAlpha = al; ctx.beginPath(); ctx.moveTo(pts[0].x - pts[0].nx * k0, pts[0].y - pts[0].ny * k0);
            for (let s = 1; s <= SEG; s++) ctx.lineTo(pts[s].x - pts[s].nx * k0, pts[s].y - pts[s].ny * k0);
            for (let s = SEG; s >= 0; s--) ctx.lineTo(pts[s].x - pts[s].nx * k1, pts[s].y - pts[s].ny * k1);
            ctx.closePath(); ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
      // fine film grain for a printed, finished look (a repeating pattern: no tile seams at any pixel ratio)
      const grain = this._grainPattern(ctx);
      if (grain) { ctx.globalAlpha = P.grain; ctx.fillStyle = grain; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    }
    _grainPattern(ctx) {
      const c = this._grainCanvas(); if (!c) return null;
      if (this._grainCtx !== ctx) { this._grainPat = ctx.createPattern(c, 'repeat'); this._grainCtx = ctx; }
      return this._grainPat;
    }
    _grainCanvas() {
      if (this._grain || !this.make) return this._grain;
      const S = 128, c = this.make(S, S), g = c.getContext('2d'), img = g.createImageData(S, S), r = rng(77);
      for (let i = 0; i < S * S; i++) { const v = r() * 255 | 0; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
      g.putImageData(img, 0, 0); return (this._grain = c);
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, THEMES };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  class SilkRibbonsElement extends HTMLElement {
    static get observedAttributes() { return ['theme', 'ribbons', 'speed', 'interactive']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block;position:relative;width:320px;height:240px;overflow:hidden;background:#0C0A0E;-webkit-tap-highlight-color:transparent}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas></canvas>';
      this.canvas = this.shadowRoot.querySelector('canvas'); this.ctx = this.canvas.getContext('2d');
      this.scene = new Scene({ makeCanvas, theme: this.getAttribute('theme') || 'ink', ribbons: +this.getAttribute('ribbons') || 7, reduced: reducedQ ? reducedQ.matches : false, t0: 2.5 });
      this._raf = 0; this._visible = true;
      this._frame = this._frame.bind(this);
      this._move = e => { if (!this._on() || this.scene.reduced) return; const [x, y] = this._pt(e); this.scene.setPointer(x, y); this._wake(); };
      this._leave = () => { this.scene.clearPointer(); this._wake(); };
      this._down = e => { if (!this._on() || !this.scene.W) return; const [x, y] = this._pt(e); this.gust(x / this.scene.W, y / this.scene.H); };
      this._rm = () => { this.scene.reduced = reducedQ.matches; if (this.scene.reduced) this.scene.clearPointer(); this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _pt(e) { const b = this.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
    _fit() {
      const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return;
      let dpr = Math.min(window.devicePixelRatio || 1, 2); if (w * h * dpr * dpr > 2.4e6) dpr = Math.max(1, Math.sqrt(2.4e6 / (w * h)));
      this.scene.resize(w, h, dpr);
      if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); }
      this._paint();
    }
    _paint() { if (!this.scene.W) return; const d = this.scene.dpr; this.ctx.setTransform(d, 0, 0, d, 0, 0); this.scene.draw(this.ctx); this._painted = true; }
    connectedCallback() {
      if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
      if (!this.hasAttribute('aria-label')) this.setAttribute('aria-label', 'Abstract flowing silk ribbons');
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
    attributeChangedCallback(n, o, v) {
      if (n === 'theme') this.scene.setTheme(v || 'ink', !this._painted); // before the first paint: no fade from the default
      if (n === 'ribbons') this.scene.setCount(+v || 7);
      if (n === 'speed') { const sp = parseFloat(v); this.scene.speed = clamp(Number.isFinite(sp) ? sp : 1, 0, 4); } // 0 = still
      if (n === 'interactive' && !this._on()) this.scene.clearPointer();
      if (this._connected) this._paint();
      this._wake();
    }
    get theme() { return this.scene.theme; }
    set theme(v) { this.setAttribute('theme', v); }
    gust(fx = 0.5, fy = 0.5) {
      if (!this.scene.W) return;
      this.scene.gust(fx * this.scene.W, fy * this.scene.H); this._wake();
      this.dispatchEvent(new CustomEvent('gust', { detail: { x: fx, y: fy }, bubbles: true }));
    }
    _on() { return this.getAttribute('interactive') !== 'false'; }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) {
      this._raf = 0; const dt = (now - this._last) / 1000; this._last = now;
      this.scene.update(dt); this._paint();
      if ((this.scene.reduced || !this.scene.speed) && !this.scene.busy) return; // reduced motion or speed 0: rest once nothing is changing
      this._raf = requestAnimationFrame(this._frame);
    }
  }
  SilkRibbonsElement.Scene = Scene;
  root.SilkRibbons = SilkRibbonsElement;
  if (!customElements.get('silk-ribbons')) customElements.define('silk-ribbons', SilkRibbonsElement);
})(typeof window !== 'undefined' ? window : globalThis);
