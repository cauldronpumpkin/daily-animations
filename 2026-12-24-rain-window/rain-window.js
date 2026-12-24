/*!
 * <rain-window> — a rainy night seen through a window: city lights glow out of focus behind fogged glass,
 * raindrops gather, slide down and merge, and each drop shows the city upside down, like real water does.
 * Canvas 2D, no dependencies, one file.
 *
 *   <script src="rain-window.js"></script>
 *   <rain-window weather="rain" style="width:100%;height:320px"></rain-window>
 *
 * Weather (changes smoothly): drizzle, rain, storm (storm adds wind and soft lightning).
 * Drag on the glass to draw through the fog; it slowly mists over again. Tap to wipe a spot.
 * Attributes: weather="drizzle|rain|storm", fog="true|false", interactive="false"
 * Properties: el.weather
 * Methods:    el.wipe(x, y) (x, y from 0 to 1 across the box), el.flash()
 * Events:     "weatherchange" (detail.weather)
 * Fills its box at any shape. Pauses off screen. Honours prefers-reduced-motion (no sliding drops, no lightning).
 * The scene engine (RainWindow.Scene) also runs in Node with @napi-rs/canvas, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const approach = (c, t, r, dt) => c + (t - c) * (1 - Math.exp(-r * dt));
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  const WEATHER = { drizzle: { spawn: 2.2, beads: 40, slide: 0.35, wind: 0, flash: 0 }, rain: { spawn: 7, beads: 85, slide: 1, wind: 0.04, flash: 0 }, storm: { spawn: 13, beads: 140, slide: 1.6, wind: 0.16, flash: 1 } };
  const NAMES = Object.keys(WEATHER);
  const FOG = '#A9B3D6';
  // city light colours: sodium amber, neon pink, teal sign, cool white, tail-light red
  const LIGHTS = [['#FFB347', 0.42], ['#FF4F9A', 0.18], ['#39D0C8', 0.14], ['#E8EEFF', 0.14], ['#FF5A4E', 0.12]];

  class Scene {
    constructor(opts = {}) {
      this.make = opts.makeCanvas; // (w, h) => canvas
      this.weather = WEATHER[opts.weather] ? opts.weather : 'rain';
      this.w = WEATHER[this.weather]; this.mix = Object.assign({}, this.w); // blended weather values
      this.fogOn = opts.fog !== false; this.fogK = this.fogOn ? 1 : 0;
      this.reduced = !!opts.reduced;
      this.seed = opts.seed ?? 5;
      this.t = 0; this.flashK = 0; this.flashT = -1; this.nextFlash = 4; this.lastWipe = -99; this._fogAcc = 0; this._evapAcc = 0;
      this.drops = []; this.W = 0; this.H = 0; this.dpr = 1;
    }
    setWeather(name) { if (WEATHER[name]) { this.weather = name; this.w = WEATHER[name]; if (!this.W) this.mix = Object.assign({}, this.w); } }
    setFog(on) { this.fogOn = !!on; if (!this.W) this.fogK = this.fogOn ? 1 : 0; }
    resize(W, H, dpr = 1) {
      W = Math.max(1, Math.round(W)); H = Math.max(1, Math.round(H));
      if (W === this.W && H === this.H && dpr === this.dpr) return false;
      const first = !this.W, oW = this.W, oH = this.H, od = this.dpr, ok = this.k, oFog = this.fog, oBeads = this.beads;
      this.W = W; this.H = H; this.dpr = dpr;
      this.k = clamp(Math.min(W, H) / 380, 0.75, 1.8); // floor keeps drops readable in small tiles
      const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
      this.bg = this.make(pw, ph); this.fog = this.make(pw, ph); this.beads = this.make(pw, ph);
      const f = this.fog.getContext('2d'); f.fillStyle = FOG; f.fillRect(0, 0, pw, ph);
      if (first) {
        this.rand = rng(this.seed);
        this._lights(); this._sprites();
        // start with a glass that already holds rain
        this.drops = [];
        const n = Math.round(this._area() * 22);
        for (let i = 0; i < n; i++) this._spawn(true);
        this._seedBeads(this.mix.beads * this._area() * 7, 0, 0, W, H); // about the density the glass settles at
        return false;
      }
      // a later resize (rotation, responsive layout) keeps the scene: the out-of-focus city and the fog
      // (with anything drawn on it) stretch to the new box, drops and beads keep their place and size,
      // and newly exposed glass gets its share of them
      const sx = W / oW, sy = H / oH, sk = this.k / ok;
      for (const L of this.lights) { L.x *= sx; L.y *= sy; L.rad *= sk; }
      for (const c of this.cars) { c.x *= sx; c.y *= sy; c.rad *= sk; c.sp *= sk; }
      f.clearRect(0, 0, pw, ph); f.drawImage(oFog, 0, 0, pw, ph);
      const cw = Math.min(oW, W) * dpr, ch = Math.min(oH, H) * dpr, oc = dpr / od;
      this.beads.getContext('2d').drawImage(oBeads, 0, 0, cw / oc, ch / oc, 0, 0, cw, ch);
      this.drops = this.drops.filter(p => p.x - p.r < W && p.y - p.r < H);
      const fill = (x0, y0, x1, y1) => {
        if (x1 - x0 < 1 || y1 - y0 < 1) return;
        const a = (x1 - x0) * (y1 - y0) / (380 * 380), n = Math.round(a * 22);
        for (let i = 0; i < n; i++) this._spawn(true, x0, y0, x1, y1);
        this._seedBeads(this.mix.beads * a * 7, x0, y0, x1, y1);
      };
      if (W > oW) fill(oW, 0, W, H);
      if (H > oH) fill(0, oH, Math.min(oW, W), H);
      return true;
    }
    _area() { return Math.max(0.45, (this.W * this.H) / (380 * 380)); } // small tiles keep a few more drops
    _lights() {
      const r = this.rand, W = this.W, H = this.H, k = this.k;
      const pick = () => { let u = r(); for (const [c, p] of LIGHTS) { if ((u -= p) <= 0) return c; } return LIGHTS[0][0]; };
      const n = Math.round(clamp(28 * Math.sqrt(this._area()) + 14, 24, 90));
      this.lights = [];
      for (let i = 0; i < n; i++) {
        const y = H * (0.25 + 0.75 * Math.pow(r(), 0.7)), near = y / H;
        this.lights.push({ x: r() * W, y, rad: (10 + r() * 28 + near * 18) * k, c: pick(), a: 0.35 + r() * 0.5, tw: 0.4 + r() * 1.6, ph: r() * TAU });
      }
      // a few drifting car lights in a low band
      this.cars = [];
      for (let i = 0; i < 4; i++) this.cars.push({ x: r() * W, y: H * (0.78 + r() * 0.12), sp: (14 + r() * 22) * k * (r() < 0.5 ? -1 : 1), rad: (16 + r() * 10) * k, ph: r() * 10 });
    }
    _sprites() { // one soft disc per colour, stamped many times (much cheaper than a gradient per light)
      this.spr = {};
      const S = 128;
      for (const [c] of LIGHTS) {
        const cv = this.make(S, S), g = cv.getContext('2d'), rg = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
        rg.addColorStop(0, c); rg.addColorStop(0.55, c + 'CC'); rg.addColorStop(0.8, c + '44'); rg.addColorStop(1, c + '00');
        g.fillStyle = rg; g.fillRect(0, 0, S, S); this.spr[c] = cv;
      }
    }
    _seedBeads(n, x0, y0, x1, y1) {
      const g = this.beads.getContext('2d'), r = this.rand, d = this.dpr, k = this.k;
      for (let i = 0; i < n; i++) this._bead(g, lerp(x0, x1, r()), lerp(y0, y1, r()), (0.6 + r() * 1.6) * k, d);
    }
    _bead(g, x, y, s, d) {
      g.fillStyle = 'rgba(8,10,30,0.24)'; g.beginPath(); g.ellipse(x * d, (y + s * 0.3) * d, s * d, s * 1.1 * d, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(235,240,255,0.5)'; g.beginPath(); g.arc((x - s * 0.3) * d, (y - s * 0.35) * d, s * 0.38 * d, 0, TAU); g.fill();
    }
    _spawn(initial, x0 = 0, y0 = 0, x1 = this.W, y1 = this.H) {
      const r = this.rand, k = this.k;
      const size = (r() < 0.2 ? 4.8 + r() * 4 : 1.8 + Math.pow(r(), 2) * 4.2) * k;
      this.drops.push({ x: lerp(x0, x1, r()), y: lerp(y0, initial ? y1 : y1 * 0.9, r()), r: size, vy: 0, vx: 0, grow: initial ? 1 : 0, slideT: 0, hold: 1 + r() * 4, seed: r() * 10, last: null });
    }
    wipe(x, y, rad) { // x, y in CSS px
      if (!this.W) return;
      this.lastWipe = this.t;
      const g = this.fog.getContext('2d'), d = this.dpr; rad = (rad || 26 * this.k) * d;
      g.save(); g.globalCompositeOperation = 'destination-out';
      const rg = g.createRadialGradient(x * d, y * d, 0, x * d, y * d, rad); rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(0.7, 'rgba(0,0,0,0.85)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(x * d, y * d, rad, 0, TAU); g.fill(); g.restore();
      const b = this.beads.getContext('2d'); b.save(); b.globalCompositeOperation = 'destination-out'; b.globalAlpha = 0.9; b.beginPath(); b.arc(x * d, y * d, rad * 0.8, 0, TAU); b.fill(); b.restore();
    }
    stroke(x0, y0, x1, y1) { if (!this.W) return; const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (6 * this.k))); for (let i = 1; i <= n; i++) this.wipe(lerp(x0, x1, i / n), lerp(y0, y1, i / n), 18 * this.k); }
    flash() { if (!this.reduced) { this.flashT = 0; } }
    // anything still changing? (the reduced-motion loop rests once the fog has misted back over)
    busy() { return !this.reduced || this.t - this.lastWipe < 30 || Math.abs(this.fogK - (this.fogOn ? 1 : 0)) > 0.005 || this.flashT >= 0 || this.drops.some(p => p.grow < 1); }

    update(dt) {
      if (!this.W) return;
      dt = clamp(dt, 0, this.reduced ? 0.3 : 0.1); this.t += dt; // the reduced-motion loop ticks slowly
      const red = this.reduced, r = this.rand, k = this.k, d = this.dpr, W = this.W, H = this.H, w = this.w, m = this.mix;
      for (const key of ['spawn', 'beads', 'slide', 'wind', 'flash']) m[key] = approach(m[key], w[key], 0.8, dt);
      this.fogK = approach(this.fogK, this.fogOn ? 1 : 0, 2, dt);
      // fog slowly creeps back over cleared glass. Applied in small batched steps: a per-frame alpha of
      // ~0.003 rounds to nothing in an 8-bit canvas, so the fog would never come back (and trails would pile up)
      const fg = this.fog.getContext('2d');
      this._fogAcc += dt;
      if (this._fogAcc >= 0.6) { fg.globalAlpha = 1 - Math.exp(-0.11 * this._fogAcc); fg.fillStyle = FOG; fg.fillRect(0, 0, W * d, H * d); fg.globalAlpha = 1; this._fogAcc = 0; }
      // new beads and new drops
      const bg = this.beads.getContext('2d');
      const area = this._area();
      if (!red) { let nb = m.beads * area * dt * 0.9; while (nb > 0) { if (nb >= 1 || r() < nb) this._bead(bg, r() * W, r() * H, (0.6 + r() * 1.6) * k, d); nb -= 1; } }
      // evaporate a little so the glass never saturates (batched for the same 8-bit reason)
      if (!red) this._evapAcc += dt;
      if (this._evapAcc >= 0.5) { bg.save(); bg.globalCompositeOperation = 'destination-out'; bg.globalAlpha = 1 - Math.exp(-0.09 * this._evapAcc); bg.fillRect(0, 0, W * d, H * d); bg.restore(); this._evapAcc = 0; }
      let ns = red ? 0 : m.spawn * area * dt; // reduced motion: the drops already there stay put, none arrive
      const cap = Math.round(80 * area + 30);
      while (ns > 0 && this.drops.length < cap) { if (ns >= 1 || r() < ns) this._spawn(false); ns -= 1; }
      // drops: stick, then slip down in jerks, leaving a trail and merging with what they meet
      const g = 520 * k;
      for (const p of this.drops) {
        p.grow = Math.min(1, p.grow + dt / 0.14);
        p.dr = p.dr == null ? p.r : approach(p.dr, p.r, 18, dt); // shown radius eases, so a merge swells rather than pops
        if (red) continue;
        const heavy = p.r > 3.6 * k;
        if (p.vy === 0) {
          // a resting drop slowly gathers mist until it is heavy enough to slip (so the glass keeps turning over)
          if (p.r < 4.2 * k) p.r += dt * 0.035 * k * (0.4 + m.slide);
          p.hold -= dt * (heavy ? 1 + m.slide : 0.25 * m.slide); if (p.hold <= 0 && heavy) { p.vy = 8 * k; p.slideT = 0.25 + r() * 0.9; }
        }
        else {
          p.slideT -= dt;
          p.vy = Math.min(p.vy + g * dt * (p.r / (6 * k)), 260 * k);
          if (p.slideT <= 0) { if (r() < 0.45) { p.vy = 0; p.hold = 0.15 + r() * 0.8; } else p.slideT = 0.2 + r() * 0.6; p.vx = (r() - 0.5) * 30 * k; }
          p.vx = approach(p.vx, m.wind * 220 * k, 2, dt);
          const ox = p.x, oy = p.y; p.x += p.vx * dt; p.y += p.vy * dt;
          // trail: clears fog and beads, leaves tiny droplets behind
          bg.save(); bg.globalCompositeOperation = 'destination-out'; bg.lineCap = 'round'; bg.lineWidth = p.r * 1.7 * d; bg.beginPath(); bg.moveTo(ox * d, oy * d); bg.lineTo(p.x * d, p.y * d); bg.stroke(); bg.restore();
          fg.save(); fg.globalCompositeOperation = 'destination-out'; fg.globalAlpha = 0.4; fg.lineCap = 'butt'; fg.lineWidth = p.r * 1.1 * d; fg.beginPath(); fg.moveTo(ox * d, oy * d); fg.lineTo(p.x * d, p.y * d); fg.stroke(); fg.restore();
          if (r() < dt * 12) { this._bead(bg, p.x + (r() - 0.5) * p.r * 0.6, p.y - p.r * 1.6, p.r * (0.2 + r() * 0.16), d); p.r *= 0.975; }
        }
      }
      if (!red) { // merge overlapping drops (the moving one absorbs the other)
        const ds = this.drops;
        for (let i = 0; i < ds.length; i++) {
          const a = ds[i]; if (a.vy === 0 || a.dead) continue;
          for (let j = 0; j < ds.length; j++) {
            const b = ds[j]; if (j === i || b.dead) continue;
            const dx = a.x - b.x, dy = a.y - b.y, rr = (a.r + b.r) * 0.8;
            if (dx * dx + dy * dy < rr * rr) { a.r = Math.min(Math.sqrt(a.r * a.r + b.r * b.r), 11 * k); b.dead = true; }
          }
        }
        this.drops = ds.filter(p => !p.dead && p.y - p.r * 2 < H);
      }
      for (const c of this.cars) { c.x += c.sp * (red ? 0 : dt); if (c.x < -60 * k) c.x = W + 60 * k; if (c.x > W + 60 * k) c.x = -60 * k; }
      // lightning: two soft pulses
      if (!red && m.flash > 0.5) { this.nextFlash -= dt; if (this.nextFlash <= 0) { this.flashT = 0; this.nextFlash = 6 + r() * 8; } }
      if (this.flashT >= 0) { this.flashT += dt; const f = this.flashT; this.flashK = f < 0.09 ? f / 0.09 : f < 0.2 ? 1 - (f - 0.09) / 0.11 * 0.7 : f < 0.3 ? 0.3 + (f - 0.2) / 0.1 * 0.5 : Math.max(0, 0.8 - (f - 0.3) / 0.9 * 0.8); if (f > 1.3) { this.flashT = -1; this.flashK = 0; } }
    }

    _paintBg() {
      const g = this.bg.getContext('2d'), d = this.dpr, W = this.W, H = this.H, red = this.reduced;
      g.setTransform(d, 0, 0, d, 0, 0);
      const sky = g.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#0B0E26'); sky.addColorStop(0.55, '#1A1D47'); sky.addColorStop(1, '#2A1E45');
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';
      for (const L of this.lights) {
        const a = L.a * (red ? 0.85 : 0.75 + 0.25 * Math.sin(this.t * L.tw + L.ph));
        g.globalAlpha = a * 0.55; g.drawImage(this.spr[L.c], L.x - L.rad, L.y - L.rad, L.rad * 2, L.rad * 2);
      }
      for (const c of this.cars) { const s = c.sp > 0 ? '#FF5A4E' : '#E8EEFF'; for (const off of [-0.6, 0.6]) { g.globalAlpha = 0.5; g.drawImage(this.spr[s], c.x + off * c.rad * 1.3 - c.rad, c.y - c.rad, c.rad * 2, c.rad * 2); } }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      if (this.flashK > 0) { g.fillStyle = `rgba(190,200,255,${0.32 * this.flashK})`; g.fillRect(0, 0, W, H); }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    draw(ctx) { // ctx is already scaled for the device pixel ratio
      if (!this.W) return;
      const d = this.dpr, W = this.W, H = this.H;
      this._paintBg();
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.bg, 0, 0);
      ctx.globalAlpha = 0.34 * this.fogK; ctx.drawImage(this.fog, 0, 0); ctx.globalAlpha = 1;
      ctx.drawImage(this.beads, 0, 0);
      ctx.restore();
      // big drops refract the scene behind them (flipped, like a tiny lens)
      for (const p of this.drops) {
        const rr = (p.dr ?? p.r) * (0.3 + 0.7 * p.grow), stretch = p.vy > 0 ? 1 + Math.min(0.35, p.vy / (600 * this.k)) : 1;
        const rx = rr, ry = rr * 1.08 * stretch;
        if (p.x + rx < 0 || p.x - rx > W || p.y - ry * 1.3 > H) continue;
        ctx.save();
        ctx.fillStyle = 'rgba(5,6,20,0.2)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + ry * 0.22, rx * 1.04, ry * 1.02, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, 0, 0, TAU); ctx.clip();
        // sample a window of the city around the drop; near an edge slide the window inside rather than squash it
        const sw = Math.min(rr * 16, W), sh = Math.min(rr * 16, H), sx = clamp(p.x - sw / 2, 0, W - sw), sy = clamp(p.y - sh / 2, 0, H - sh);
        ctx.translate(p.x, p.y); ctx.scale(1, -1);
        if (sw > 1 && sh > 1) ctx.drawImage(this.bg, sx * d, sy * d, sw * d, sh * d, -rx, -ry, rx * 2, ry * 2);
        ctx.fillStyle = 'rgba(169,179,214,0.16)'; ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
        ctx.restore();
        ctx.strokeStyle = 'rgba(255,236,210,0.28)'; ctx.lineWidth = Math.max(0.6, rr * 0.16); ctx.beginPath(); ctx.ellipse(p.x, p.y, rx * 0.86, ry * 0.86, 0, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.ellipse(p.x - rx * 0.32, p.y - ry * 0.4, rx * 0.22, ry * 0.16, -0.5, 0, TAU); ctx.fill();
      }
      // soft vignette so the edges sit well in a card
      const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.62);
      vg.addColorStop(0, 'rgba(5,6,20,0)'); vg.addColorStop(1, 'rgba(5,6,20,0.45)');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, WEATHER, NAMES };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  class RainWindowElement extends HTMLElement {
    static get observedAttributes() { return ['weather', 'fog', 'interactive']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block;position:relative;width:320px;height:240px;overflow:hidden;background:#141738;touch-action:pan-y;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas></canvas>';
      this.canvas = this.shadowRoot.querySelector('canvas'); this.ctx = this.canvas.getContext('2d');
      this.scene = new Scene({ makeCanvas, weather: this.getAttribute('weather') || 'rain', fog: this.getAttribute('fog') !== 'false', reduced: reducedQ ? reducedQ.matches : false });
      this._raf = 0; this._visible = true; this._last = null; this._drag = null;
      this._frame = this._frame.bind(this);
      this._down = e => { if (!this._on()) return; const [x, y] = this._pt(e); this._drag = [x, y]; this.scene.wipe(x, y); this._wake(); };
      this._move = e => { if (!this._drag) return; const [x, y] = this._pt(e); this.scene.stroke(this._drag[0], this._drag[1], x, y); this._drag = [x, y]; this._wake(); };
      this._up = () => { this._drag = null; };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _pt(e) { const b = this.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
    _fit() {
      const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return;
      let dpr = Math.min(window.devicePixelRatio || 1, 2); if (w * h * dpr * dpr > 2.2e6) dpr = Math.max(1, Math.sqrt(2.2e6 / (w * h)));
      if (this.scene.resize(w, h, dpr) || this.canvas.width !== Math.round(w * dpr)) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); }
      this._paint();
    }
    _paint() { const d = this.scene.dpr; this.ctx.setTransform(d, 0, 0, d, 0, 0); this.scene.draw(this.ctx); }
    connectedCallback() {
      if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
      if (!this.hasAttribute('aria-label')) this.setAttribute('aria-label', 'Rain running down a window with city lights behind');
      this.addEventListener('pointerdown', this._down); window.addEventListener('pointermove', this._move); window.addEventListener('pointerup', this._up); window.addEventListener('pointercancel', this._up);
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => { this._fit(); this._wake(); }); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._fit(); this._wake();
    }
    disconnectedCallback() {
      this._connected = false; this._stop();
      this.removeEventListener('pointerdown', this._down); window.removeEventListener('pointermove', this._move); window.removeEventListener('pointerup', this._up); window.removeEventListener('pointercancel', this._up);
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis);
      if (this._ro) this._ro.disconnect();
      if (this._io) this._io.disconnect();
    }
    attributeChangedCallback(n, o, v) {
      if (n === 'weather' && v && v !== this.scene.weather && WEATHER[v]) { this.scene.setWeather(v); this.dispatchEvent(new CustomEvent('weatherchange', { detail: { weather: v }, bubbles: true })); }
      if (n === 'fog') this.scene.setFog(v !== 'false');
      this._wake();
    }
    get weather() { return this.scene.weather; }
    set weather(v) { if (WEATHER[v]) this.setAttribute('weather', v); }
    wipe(fx = 0.5, fy = 0.5) { this.scene.wipe(fx * this.scene.W, fy * this.scene.H); this._wake(); }
    flash() { this.scene.flash(); this._wake(); }
    _on() { return this.getAttribute('interactive') !== 'false'; }
    _wake() { clearTimeout(this._idle); if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; clearTimeout(this._idle); }
    _frame(now) {
      this._raf = 0; const dt = (now - this._last) / 1000; this._last = now;
      this.scene.update(dt); this._paint();
      // reduced motion: a slow loop (about 4 fps, keeping the real time step) only while something is still
      // settling, such as fog misting back over a drawing; then it rests until the next touch or change
      if (this.scene.reduced) {
        if (this.scene.busy()) this._idle = setTimeout(() => { this._idle = 0; if (this._connected && this._visible && !document.hidden && !this._raf) this._raf = requestAnimationFrame(this._frame); }, 250);
        return;
      }
      this._raf = requestAnimationFrame(this._frame);
    }
  }
  RainWindowElement.Scene = Scene;
  root.RainWindow = RainWindowElement;
  if (!customElements.get('rain-window')) customElements.define('rain-window', RainWindowElement);
})(typeof window !== 'undefined' ? window : globalThis);
