/*!
 * <orbit-loader> — a particle loader with real states: a comet that orbits while loading, a ring that fills
 * with progress, and a swarm that folds itself into a check mark on success or a cross on error.
 * Canvas 2D, no dependencies, one file.
 *
 *   <script src="orbit-loader.js"></script>
 *   <orbit-loader state="loading" style="width:96px;height:96px"></orbit-loader>
 *
 * States (like a Rive state machine), changed by attribute or method; every change is a smooth flight:
 *   loading  — indeterminate: a comet of particles orbits; the head races ahead, then the tail catches up
 *   loading + progress="0.4" — determinate: particles spread along an arc that fills to the value
 *   success  — the swarm folds into a check mark with a soft burst
 *   error    — the swarm folds into a cross and gives a small shake
 *   idle     — a quiet, breathing ring
 * Attributes: state="loading|success|error|idle", progress="0..1" (leave out for indeterminate),
 *             color="#7C5CFF", success-color="#2FCB8E", error-color="#FF5D5D" (without color: the CSS variable --orbit-color)
 * Properties: el.state, el.progress
 * Methods:    el.success(), el.error(), el.reset()  (reset = back to loading)
 * Events:     "statechange" (detail.state)
 * Transparent background; works on light and dark surfaces. Honours prefers-reduced-motion.
 * The scene engine (OrbitLoader.Scene) also runs in Node with @napi-rs/canvas, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const approach = (c, t, r, dt) => c + (t - c) * (1 - Math.exp(-r * dt));
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function parseColor(c, fallback) {
    if (typeof c !== 'string') return fallback;
    let m = c.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (m) { let h = m[1]; if (h.length === 3) h = h.split('').map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
    m = c.match(/^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i); if (m) return [+m[1], +m[2], +m[3]];
    return fallback;
  }
  const STATES = ['loading', 'success', 'error', 'idle'];
  const N = 44;
  const DEFAULTS = { main: [124, 92, 255], ok: [47, 203, 142], bad: [255, 93, 93] };
  const ease = u => u * u * (3 - 2 * u);
  // indeterminate spinner rhythm: the head races ahead to stretch the tail, then the tail catches up,
  // while the whole comet turns steadily (the classic material-style spinner)
  const SPIN = 3.4, PERIOD = 1.5, MIN_ARC = 0.1 * TAU, ARC_GAIN = 0.56 * TAU;
  const FLY = 0.3, STAGGER = 0.32, BURST_DELAY = 0.42, BURST_LEN = 0.9;

  // points spread evenly along a polyline (unit coordinates, centre 0,0, radius 1)
  function along(poly, n) {
    const seg = []; let total = 0;
    for (let i = 1; i < poly.length; i++) { const l = Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]); seg.push(l); total += l; }
    const out = [];
    for (let k = 0; k < n; k++) {
      let d = (k / (n - 1)) * total, i = 0;
      while (i < seg.length - 1 && d > seg[i]) { d -= seg[i]; i++; }
      const u = seg[i] ? d / seg[i] : 0; out.push([lerp(poly[i][0], poly[i + 1][0], u), lerp(poly[i][1], poly[i + 1][1], u)]);
    }
    return out;
  }
  const CHECK = along([[-0.52, 0.02], [-0.16, 0.38], [0.56, -0.36]], N);
  const CROSS = (() => { const a = along([[-0.42, -0.42], [0.42, 0.42]], N / 2), b = along([[0.42, -0.42], [-0.42, 0.42]], N / 2); const o = []; for (let i = 0; i < N / 2; i++) o.push(a[i], b[i]); return o; })();

  class Scene {
    constructor(opts = {}) {
      this.reduced = !!opts.reduced;
      this.col = { main: parseColor(opts.color, DEFAULTS.main), ok: parseColor(opts.successColor, DEFAULTS.ok), bad: parseColor(opts.errorColor, DEFAULTS.bad) };
      this.state = STATES.includes(opts.state) ? opts.state : 'loading';
      this.progress = null; this.setProgress(opts.progress); this.shown = this.progress ?? 0; this.shownV = 0;
      this.t = 0; this.since = 1; this.shake = { x: 0, v: 0 }; this.pop = { x: 0, v: 0 }; this.burst = -1;
      this.tint = this._tintFor(this.state).slice();
      this.spin = -Math.PI / 2 - MIN_ARC; this.cyc = 0; this.head = -Math.PI / 2; this.tail = this.spin; this.ring = 0;
      this.fly = null; this.join = 0; this.joinKind = null; this.joinOut = false; this._prevT = null;
      const r = rng(opts.seed ?? 4);
      this.p = [];
      const T0 = this._targets(this.state, this.progress != null); // start in place, so even the first paint is right
      for (let i = 0; i < N; i++) this.p.push({ x: T0[i][0], y: T0[i][1], vx: 0, vy: 0, w: T0[i][2], tvx: 0, tvy: 0, jmp: true, k: 150 + r() * 70, c: 13 + r() * 5 });
    }
    // snap: jump straight to the new colours (used before the first frame, so a custom colour never fades in from violet)
    setColors(c, snap) { for (const k of ['main', 'ok', 'bad']) if (c[k]) this.col[k] = c[k]; if (snap) this.tint = this._tintFor(this.state).slice(); }
    _depart(oldState, oldDet) {
      // particles leave one after another, so shapes draw themselves; the old shape keeps moving until each particle leaves
      this.fly = this.fly && this.since < FLY + STAGGER ? { snap: this.p.map(p => [p.x, p.y, p.w, p.vx, p.vy]) } : { state: oldState, det: oldDet };
      this.since = 0;
    }
    setState(s) {
      if (!STATES.includes(s) || s === this.state) return false;
      const old = this.state; this.state = s;
      this._depart(old, this.progress != null);
      if (this.joinKind) this.joinOut = true;
      this.burst = s === 'success' ? 0 : -1;
      if (s === 'error') { this.shake.v += this.reduced ? 0 : 11; }
      return true;
    }
    setProgress(v) {
      const was = this.progress != null;
      this.progress = v == null || v === '' || isNaN(v) ? null : clamp(+v, 0, 1);
      if (was !== (this.progress != null) && this.state === 'loading' && this.p) this._depart('loading', was);
    }
    _tintFor(s) { return s === 'success' ? this.col.ok : s === 'error' ? this.col.bad : this.col.main; }

    _targets(state, det) {
      const T = [], t = this.t, red = this.reduced;
      if (state === 'success') return CHECK.map(([x, y]) => [x * 0.86, y * 0.86, 1]);
      if (state === 'error') return CROSS.map(([x, y]) => [x * 0.9, y * 0.9, 1]);
      if (state === 'idle') {
        for (let i = 0; i < N; i++) { const a = -Math.PI / 2 - (i / N) * TAU + t * (red ? 0 : 0.25), rr = 0.62 + (red ? 0 : 0.035 * Math.sin(t * 1.6)); T.push([Math.cos(a) * rr, Math.sin(a) * rr, 0.45]); }
        return T;
      }
      if (det) { // determinate: an arc from the top that fills clockwise
        const span = Math.max(0.02, this.shown) * TAU;
        for (let i = 0; i < N; i++) {
          const u = 1 - i / (N - 1), a = -Math.PI / 2 + u * span; // index 0 is the leading end, like the comet's head
          const shimmer = red ? 0 : 0.008 * Math.sin(u * span * 3 - t * 5);
          T.push([Math.cos(a) * (0.78 + shimmer), Math.sin(a) * (0.78 + shimmer), 0.55 + 0.45 * u]);
        }
        return T;
      }
      // indeterminate: a comet whose tail stretches and shrinks
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1), a = lerp(this.head, this.tail, u);
        T.push([Math.cos(a) * 0.78, Math.sin(a) * 0.78, 1 - u * 0.85]);
      }
      return T;
    }
    _advance(h) { // move every clock on by one sub-step
      const red = this.reduced, det = this.progress != null;
      this.t += h; this.since += h; this.spin += h * (red ? 2.2 : SPIN);
      if (red) { this.tail = this.spin; this.head = this.spin + 0.5 * TAU; }
      else {
        this.cyc += h / PERIOD; const n = Math.floor(this.cyc), ph = this.cyc - n;
        this.tail = this.spin + ARC_GAIN * (n + ease(clamp(ph * 2 - 1, 0, 1)));
        this.head = this.spin + MIN_ARC + ARC_GAIN * (n + ease(clamp(ph * 2, 0, 1)));
      }
      const w0 = det ? 9 : 6, goal = det ? this.progress : 0; // critically damped: the arc eases in and out of each change
      this.shownV += (w0 * w0 * (goal - this.shown) - 2 * w0 * this.shownV) * h; this.shown += this.shownV * h;
      if (this.fly && (red || this.since >= FLY + STAGGER)) this.fly = null;
    }
    _blend() { // targets, blended from the previous state's (still moving) targets as each particle departs
      const T = this._targets(this.state, this.progress != null);
      if (!this.fly) return T;
      const f = this.fly, F = f.snap ? f.snap.map(([x, y, w, vx, vy]) => { const m = 0.08 * (1 - Math.exp(-this.since / 0.08)); return [x + vx * m, y + vy * m, w]; }) : this._targets(f.state, f.det);
      for (let i = 0; i < N; i++) {
        const e = ease(clamp((this.since - (i / N) * STAGGER) / FLY, 0, 1));
        if (e < 1) T[i] = [lerp(F[i][0], T[i][0], e), lerp(F[i][1], T[i][1], e), lerp(F[i][2], T[i][2], e)];
      }
      return T;
    }
    update(dt) {
      dt = clamp(dt || 0, 1e-4, 0.1);
      const red = this.reduced, shape = this.state === 'success' || this.state === 'error';
      const want = this._tintFor(this.state); for (let i = 0; i < 3; i++) this.tint[i] = approach(this.tint[i], want[i], 9, dt);
      // springs that know where their target is going (velocity and acceleration feed-forward), so a fast orbit stays
      // tight, round and ordered; a target that jumps is left to the spring alone. Fixed sub-steps keep it stable.
      const comet = this.state === 'loading' && this.progress == null && !red;
      let done = 0;
      while (done < dt - 1e-9) {
        const h = Math.min(dt - done, 1 / 240); done += h;
        this._advance(h);
        const T = this._blend(), P = this._prevT;
        for (let i = 0; i < N; i++) {
          const p = this.p[i], q = T[i], o = P && P[i];
          const jump = !o || Math.hypot(q[0] - o[0], q[1] - o[1]) / h > 30;
          const tvx = jump ? 0 : (q[0] - o[0]) / h, tvy = jump ? 0 : (q[1] - o[1]) / h;
          const tax = jump || p.jmp ? 0 : (tvx - p.tvx) / h, tay = jump || p.jmp ? 0 : (tvy - p.tvy) / h;
          p.tvx = tvx; p.tvy = tvy; p.jmp = jump;
          const k = red ? 260 : comet ? 700 : p.k, c = red ? 32 : comet ? 42 : p.c;
          p.vx += (k * (q[0] - p.x) + c * (tvx - p.vx) + tax) * h; p.vy += (k * (q[1] - p.y) + c * (tvy - p.vy) + tay) * h;
          p.x += p.vx * h; p.y += p.vy * h;
          p.w = approach(p.w, q[2], 12, h);
        }
        this._prevT = T;
        this.shake.v += (-900 * this.shake.x - 14 * this.shake.v) * h; this.shake.x += this.shake.v * h;
        this.pop.v += (-500 * this.pop.x - 16 * this.pop.v) * h; this.pop.x += this.pop.v * h;
      }
      this.ring = approach(this.ring, this.state === 'loading' && this.progress != null ? 1 : 0, 8, dt);
      // the stroke that joins a finished check or cross; it fades out quickly when the shape is left
      if (this.joinOut) { this.join -= dt / 0.15; if (this.join <= 0) { this.join = 0; this.joinKind = null; this.joinOut = false; } }
      if (!this.joinOut && shape) { this.joinKind = this.state; this.join = red ? clamp(this.since / 0.3, 0, 1) : clamp((this.since - 0.2) / 0.3, 0, 1); }
      // success: a burst ring and a small pop once the check has formed
      if (this.burst >= 0) {
        const b0 = this.burst; this.burst += dt;
        if (b0 < BURST_DELAY && this.burst >= BURST_DELAY && !red) this.pop.v += 7;
        if (this.burst > BURST_DELAY + BURST_LEN) this.burst = -1;
      }
    }
    get busy() {
      if (this.state === 'loading' || (this.state === 'idle' && !this.reduced) || this.fly || this.burst >= 0 || this.joinOut) return true;
      if ((this.state === 'success' || this.state === 'error') && this.join < 1) return true;
      const want = this._tintFor(this.state);
      if (Math.abs(this.ring - (this.state === 'loading' && this.progress != null ? 1 : 0)) > 0.004) return true;
      if (this.tint.some((v, i) => Math.abs(v - want[i]) > 0.5)) return true;
      return Math.abs(this.shake.x) + Math.abs(this.shake.v) + Math.abs(this.pop.x) + Math.abs(this.pop.v) > 0.002 ||
        this.p.some((p, i) => Math.abs(p.vx) + Math.abs(p.vy) > 0.002 || (this._prevT && Math.abs(p.w - this._prevT[i][2]) > 0.005));
    }

    draw(ctx, W, H) {
      const S = Math.min(W, H), R = S * 0.42, cx = W / 2 + this.shake.x * S * 0.08, cy = H / 2;
      const scale = 1 + this.pop.x * 0.1, c = this.tint.map(v => v | 0), red = this.reduced;
      const dot = Math.max(S * 0.026, 1); // never thinner than about 2 px, so it still reads inside a 20 px button
      ctx.clearRect(0, 0, W, H);
      // faint track ring while loading with progress
      if (this.ring > 0.01) { ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${0.16 * this.ring})`; ctx.lineWidth = Math.max(1, S * 0.03); ctx.beginPath(); ctx.arc(cx, cy, R * 0.78 * scale, 0, TAU); ctx.stroke(); }
      // success burst: a ring of light that grows and fades
      if (this.burst >= BURST_DELAY && !red) { const b = (this.burst - BURST_DELAY) / BURST_LEN; ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${0.45 * (1 - b)})`; ctx.lineWidth = Math.max(1, S * 0.025 * (1 - b)); ctx.beginPath(); ctx.arc(cx, cy, R * (0.62 + ease(b) * 0.46), 0, TAU); ctx.stroke(); }
      // join the swarm into a stroke when it forms a shape, so the check and cross read clearly
      const settle = this.join;
      if (settle > 0.002) {
        ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${settle})`; ctx.lineWidth = dot * 2.1; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath();
        const P = (i) => [cx + this.p[i].x * R * scale, cy + this.p[i].y * R * scale];
        // while the shape forms, the stroke only joins particles that have landed, so it is drawn like a pen
        const landed = (i) => this.joinOut || !this.fly || (this.since - (i / N) * STAGGER) / FLY >= 0.92;
        const line = (s, step) => { if (!landed(s)) return; ctx.moveTo(...P(s)); for (let i = s + step; i < N && landed(i); i += step) ctx.lineTo(...P(i)); };
        if (this.joinKind === 'success') line(0, 1); else { line(0, 2); line(1, 2); }
        ctx.stroke();
      }
      // particles, each with a short motion streak
      for (let i = 0; i < N; i++) {
        const p = this.p[i], w = p.w, x = cx + p.x * R * scale, y = cy + p.y * R * scale;
        const r = dot * (0.45 + 0.75 * w), a = clamp(0.25 + 0.75 * w, 0, 1) * (1 - settle * 0.6);
        const sp = Math.hypot(p.vx, p.vy) * R;
        if (sp > S * 0.5 && !red) { ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${a * 0.35})`; ctx.lineWidth = r * 1.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - p.vx * R * 0.035, y - p.vy * R * 0.035); ctx.stroke(); }
        ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${a})`; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, STATES, parseColor };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  class OrbitLoaderElement extends HTMLElement {
    static get observedAttributes() { return ['state', 'progress', 'color', 'success-color', 'error-color']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:64px;height:64px}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas></canvas>';
      this.canvas = this.shadowRoot.querySelector('canvas'); this.ctx = this.canvas.getContext('2d');
      this.scene = new Scene({ state: this.getAttribute('state') || 'loading', progress: this._prog(), reduced: reducedQ ? reducedQ.matches : false });
      this._colors();
      this._raf = 0; this._visible = true;
      this._frame = this._frame.bind(this);
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _prog() { const v = this.getAttribute('progress'); return v == null || v === '' ? null : parseFloat(v); }
    _colors() {
      // attribute first, then the CSS variable (readable only once connected), then the default; a removed attribute reverts
      const cs = this.isConnected && typeof getComputedStyle === 'function' ? getComputedStyle(this) : null;
      const cssMain = cs ? parseColor(cs.getPropertyValue('--orbit-color'), null) : null;
      this.scene.setColors({
        main: parseColor(this.getAttribute('color'), null) || cssMain || DEFAULTS.main,
        ok: parseColor(this.getAttribute('success-color'), null) || DEFAULTS.ok,
        bad: parseColor(this.getAttribute('error-color'), null) || DEFAULTS.bad,
      }, !this._started); // before the first frame, jump straight to the colour instead of fading in from the default
    }
    _fit() {
      const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); }
      this._dpr = dpr; this._w = w; this._h = h; this._paint();
    }
    _paint() { if (!this._w) return; this.ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0); this.scene.draw(this.ctx, this._w, this._h); }
    connectedCallback() {
      if (!this.hasAttribute('role')) this.setAttribute('role', 'progressbar');
      this._aria();
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => { this._fit(); this._wake(); }); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._colors(); this._fit(); this._wake();
    }
    disconnectedCallback() {
      this._connected = false; this._stop();
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis);
      if (this._ro) this._ro.disconnect();
      if (this._io) this._io.disconnect();
    }
    _aria() {
      const s = this.scene.state, p = this.scene.progress;
      this.setAttribute('aria-label', s === 'success' ? 'Done' : s === 'error' ? 'Failed' : s === 'idle' ? 'Waiting' : 'Loading');
      this.setAttribute('aria-busy', s === 'loading' ? 'true' : 'false');
      if (p != null && s === 'loading') { this.setAttribute('aria-valuemin', '0'); this.setAttribute('aria-valuemax', '100'); this.setAttribute('aria-valuenow', Math.round(p * 100)); }
      else this.removeAttribute('aria-valuenow');
    }
    attributeChangedCallback(n, o, v) {
      if (n === 'state' && this.scene.setState(v || 'loading')) this.dispatchEvent(new CustomEvent('statechange', { detail: { state: this.scene.state }, bubbles: true }));
      if (n === 'progress') this.scene.setProgress(this._prog());
      if (n.endsWith('color')) this._colors();
      if (this._connected) this._aria();
      this._wake();
    }
    get state() { return this.scene.state; }
    set state(v) { if (STATES.includes(v)) this.setAttribute('state', v); }
    get progress() { return this.scene.progress; }
    set progress(v) { if (v == null) this.removeAttribute('progress'); else this.setAttribute('progress', clamp(+v, 0, 1)); }
    success() { this.state = 'success'; }
    error() { this.state = 'error'; }
    reset() { this.removeAttribute('progress'); this.state = 'loading'; }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) {
      this._raf = 0; const dt = (now - this._last) / 1000; this._last = now;
      this._started = true; this.scene.update(dt); this._paint();
      if (!this.scene.busy) return; // shapes rest once settled
      this._raf = requestAnimationFrame(this._frame);
    }
  }
  OrbitLoaderElement.Scene = Scene;
  root.OrbitLoader = OrbitLoaderElement;
  if (!customElements.get('orbit-loader')) customElements.define('orbit-loader', OrbitLoaderElement);
})(typeof window !== 'undefined' ? window : globalThis);
