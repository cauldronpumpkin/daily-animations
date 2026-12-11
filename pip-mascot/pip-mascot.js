/*!
 * <pip-mascot> — an interactive, state-driven mascot. No dependencies, ~1 file.
 *
 * Use in any web app or WebView:
 *   <script src="pip-mascot.js"></script>
 *   <pip-mascot theme="peach" style="width:240px;height:240px"></pip-mascot>
 *
 * States (like a Rive state machine): idle -> curious (pointer nearby) -> happy (pointer on it)
 *   -> jump (tap) ; idle for `sleep-after` seconds -> sleepy ; any input -> wakes up.
 * Attributes: theme="peach|mint|lilac|sky", sleep-after="8" (seconds, 0 = never), track="self|window".
 * Methods:    el.jump(), el.sleep(), el.wake(), el.lookAt(x, y)   (x, y in -1..1)
 * Events:     "statechange"  (event.detail.state = "idle" | "curious" | "happy" | "sleepy")
 *             "tap"
 * The drawing engine (PipMascot.Sim) also runs in Node for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const approach = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

  const THEMES = {
    peach: { body0: '#FFC59E', body1: '#FF7F66', belly: '#FFE3CF', rim: '#FFE9DA', limb: '#F26B57', cheek: '#FF6F91', eye: '#2B1B3D', leaf: '#5BC489', leaf2: '#3FA56F', mouth: '#7A2340', tongue: '#FF8FA3' },
    mint:  { body0: '#B9F3D7', body1: '#3CC79A', belly: '#E3FBEF', rim: '#E9FFF5', limb: '#2FB287', cheek: '#FF8BA7', eye: '#183A37', leaf: '#FFB547', leaf2: '#F08A24', mouth: '#1E4B44', tongue: '#FF8FA3' },
    lilac: { body0: '#E2D2FF', body1: '#9B7BF0', belly: '#F3ECFF', rim: '#F6F0FF', limb: '#8A68E6', cheek: '#FF86B7', eye: '#241A45', leaf: '#62D3B4', leaf2: '#38B293', mouth: '#3E2470', tongue: '#FF9BC0' },
    sky:   { body0: '#BFE4FF', body1: '#4C9DF2', belly: '#E6F4FF', rim: '#EEF8FF', limb: '#3E8BE0', cheek: '#FF8DA1', eye: '#14263F', leaf: '#FFD166', leaf2: '#F4A63A', mouth: '#173457', tongue: '#FF8FA3' },
  };

  function rng(seed) { // mulberry32
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ------------------------------------------------------------------ simulation
  class Sim {
    constructor(opts = {}) {
      this.theme = THEMES[opts.theme] || THEMES.peach;
      this.sleepAfter = opts.sleepAfter ?? 8;
      this.reduced = !!opts.reducedMotion;
      this.rand = rng(opts.seed ?? 7);
      this.t = 0;
      this.pointer = null;        // {x,y} in design space (512x512), or null
      this.idleFor = 0;
      this.look = { x: 0, y: 0 };
      this.happy = 0; this.curious = 0; this.sleep = 0; this.surprise = 0;
      this.y = 0; this.vy = 0;    // jump height (negative = up)
      this.sq = 0; this.sqv = 0;  // squash/stretch spring
      this.ant = 0; this.antv = 0;// antenna spring
      this.blink = 0; this.nextBlink = 1.2; this.blinkT = -1;
      this.wave = 0;
      this.parts = [];
      this.zTimer = 0;
      this.state = 'idle';
      this.onState = null;
    }
    setPointer(x, y) { if (this.sleep > 0.5) this.wake(); this.pointer = { x, y }; this.idleFor = 0; }
    clearPointer() { this.pointer = null; }
    lookAt(nx, ny) { this.pointer = { x: 256 + nx * 220, y: 300 + ny * 200 }; this.idleFor = 0; }
    wake() { if (this.sleep > 0.3) this.surprise = 1; this.sleep = Math.min(this.sleep, 0.6); this.idleFor = 0; }
    goToSleep() { this.idleFor = Math.max(this.idleFor, this.sleepAfter || 1e9) ; this.forceSleep = true; }
    onBody(x, y) { const dx = (x - 256) / 140, dy = (y - (300 + this.y)) / 135; return dx * dx + dy * dy < 1; }
    press(x, y) {
      const wasAsleep = this.sleep > 0.5;
      this.idleFor = 0; this.forceSleep = false;
      if (wasAsleep) { this.wake(); return; }
      if (this.y > -2) { // grounded
        this.vy = this.reduced ? -330 : -640;
        this.sq -= 0.0; this.sqv -= 3.2;           // stretch on take-off
        const n = this.reduced ? 3 : 7;
        for (let i = 0; i < n; i++) {
          const a = -Math.PI / 2 + (i - (n - 1) / 2) * 0.32 + (this.rand() - 0.5) * 0.2;
          const sp = 140 + this.rand() * 120;
          this.parts.push({ k: i % 3 === 1 ? 'spark' : 'heart', x: 256 + (this.rand() - 0.5) * 60, y: 175 + this.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: 0, max: 1.1 + this.rand() * 0.5, s: 0.7 + this.rand() * 0.5, r: (this.rand() - 0.5) * 0.8 });
        }
      }
    }
    update(dt) {
      dt = Math.min(dt, 1 / 20);
      this.t += dt;
      const p = this.pointer;
      if (!p) this.idleFor += dt;
      // ----- state machine -----
      const sleeping = this.forceSleep || (this.sleepAfter > 0 && this.idleFor > this.sleepAfter);
      const on = p && this.onBody(p.x, p.y);
      let state = sleeping ? 'sleepy' : on ? 'happy' : p ? 'curious' : 'idle';
      if (state !== this.state) { this.state = state; this.onState && this.onState(state); }
      this.sleep = approach(this.sleep, sleeping ? 1 : 0, sleeping ? 1.6 : 6, dt);
      this.happy = approach(this.happy, on ? 1 : 0, 7, dt);
      this.curious = approach(this.curious, p && !on ? 1 : 0, 5, dt);
      this.surprise = approach(this.surprise, 0, 2.2, dt);
      // ----- look target -----
      let tx, ty;
      if (p) { tx = clamp((p.x - 256) / 200, -1, 1); ty = clamp((p.y - (290 + this.y)) / 200, -1, 1); }
      else {
        const t = this.t;
        tx = Math.sin(t * 0.53) * 0.55 + Math.sin(t * 1.31 + 1) * 0.2;
        ty = Math.sin(t * 0.41 + 2) * 0.25 + Math.sin(t * 0.97) * 0.1;
        // occasional quick glances
        const g = Math.sin(t * 0.23 + 0.4); if (g > 0.93) tx = Math.sign(Math.sin(t * 0.11)) * 0.9;
      }
      tx = lerp(tx, 0, this.sleep); ty = lerp(ty, 0.35, this.sleep);
      const lookRate = p ? 10 : 4;
      this.look.x = approach(this.look.x, tx, lookRate, dt);
      this.look.y = approach(this.look.y, ty, lookRate, dt);
      // ----- jump physics -----
      const wasAir = this.y < -0.5;
      this.vy += 2300 * dt; this.y += this.vy * dt;
      if (this.y >= 0) {
        if (wasAir && this.vy > 120) { this.sqv += Math.min(5.5, this.vy / 130); }
        this.y = 0; this.vy = 0;
      }
      // squash spring (sq>0 = squashed, <0 = stretched)
      const k = 230, c = 11;
      this.sqv += (-k * this.sq - c * this.sqv) * dt; this.sq += this.sqv * dt;
      // antenna spring, driven by vertical motion and gaze
      const drive = this.vy * 0.0016 + this.sqv * 0.02 + this.look.x * 0.25 + Math.sin(this.t * 1.7) * 0.06 * (1 - this.sleep);
      this.antv += (-60 * (this.ant - drive) - 4.2 * this.antv) * dt; this.ant += this.antv * dt;
      // ----- blink -----
      if (this.sleep < 0.5) {
        this.nextBlink -= dt;
        if (this.nextBlink <= 0) { this.blinkT = 0; this.nextBlink = this.rand() < 0.2 ? 0.22 : 2 + this.rand() * 3.2; }
      }
      if (this.blinkT >= 0) { this.blinkT += dt; if (this.blinkT > 0.16) this.blinkT = -1; }
      this.blink = this.blinkT >= 0 ? Math.sin((this.blinkT / 0.16) * Math.PI) : 0;
      // wave
      this.wave = approach(this.wave, this.happy > 0.5 ? 1 : 0, 6, dt);
      // ----- particles -----
      if (this.sleep > 0.85) {
        this.zTimer -= dt;
        if (this.zTimer <= 0) { this.zTimer = 1.15; this.parts.push({ k: 'z', x: 330, y: 200, vx: 30, vy: -46, life: 0, max: 2.6, s: 0.9 + this.rand() * 0.3, r: -0.2 }); }
      }
      for (const q of this.parts) {
        q.life += dt; q.x += q.vx * dt; q.y += q.vy * dt;
        if (q.k === 'z') { q.x += Math.sin(q.life * 3) * 18 * dt; } else { q.vy += 260 * dt; q.vx *= Math.exp(-1.5 * dt); }
      }
      this.parts = this.parts.filter(q => q.life < q.max);
    }

    // ---------------------------------------------------------------- drawing
    draw(ctx, size, opts = {}) {
      const th = this.theme, t = this.t, s = size / 512;
      ctx.save(); ctx.scale(s, s);
      const breathRate = lerp(2.4, 1.1, this.sleep);
      const breath = Math.sin(t * breathRate * TAU / 2.4) * lerp(0.018, 0.035, this.sleep);
      const sq = clamp(this.sq, -0.35, 0.4);
      const sx = 1 + sq * 0.9 - breath * 0.4 + this.happy * 0.015 * Math.sin(t * 9);
      const sy = 1 - sq + breath;
      const footY = 418, y = this.y;
      // ground shadow
      const air = clamp(-y / 160, 0, 1);
      ctx.save(); ctx.globalAlpha = 0.22 * (1 - air * 0.6);
      ctx.fillStyle = '#2B1B3D';
      ctx.beginPath(); ctx.ellipse(256, footY + 10, 118 * sx * (1 - air * 0.35), 16 * (1 - air * 0.3), 0, 0, TAU); ctx.fill(); ctx.restore();

      ctx.save();
      ctx.translate(256, footY + y); ctx.scale(sx, sy); ctx.translate(-256, -footY);
      // lean towards gaze
      ctx.translate(256, footY); ctx.rotate(this.look.x * 0.05 * (1 - this.sleep) + Math.sin(t * 0.8) * 0.01); ctx.translate(-256, -footY);

      // feet
      ctx.fillStyle = th.limb;
      [-1, 1].forEach(d => { ctx.beginPath(); ctx.ellipse(256 + d * 56, footY - 4, 34, 17, 0, 0, TAU); ctx.fill(); });
      // arms (behind body edge)
      const arm = (d) => {
        const wave = d > 0 ? this.wave * (Math.sin(t * 13) * 0.55 - 1.2) : 0;
        const rest = d * (0.25 + Math.sin(t * 2.1 + d) * 0.06) - this.sleep * d * 0.15 - this.surprise * d * 0.6;
        ctx.save(); ctx.translate(256 + d * 124, 318); ctx.rotate(rest + wave * d);
        ctx.beginPath(); ctx.ellipse(d * 20, 18, 22, 36, -d * 0.35, 0, TAU); ctx.fillStyle = th.limb; ctx.fill(); ctx.restore();
      };
      arm(-1); arm(1);

      // antenna sprout (drawn before body so the stem tucks in)
      const ax = 256 + this.look.x * 10, ay = 168;
      const ang = this.ant * 0.9 + this.surprise * Math.sin(t * 30) * 0.15;
      const len = 58 - this.sleep * 14;
      const tipX = ax + Math.sin(ang) * len, tipY = ay - Math.cos(ang) * len;
      ctx.strokeStyle = th.leaf2; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ax, ay + 20); ctx.quadraticCurveTo(ax + Math.sin(ang) * len * 0.3, ay - len * 0.5, tipX, tipY); ctx.stroke();
      const leaf = (dir, scale) => {
        ctx.save(); ctx.translate(tipX, tipY); ctx.rotate(ang + dir * (0.9 - this.sleep * 0.5) + dir * Math.sin(t * 2.3) * 0.08);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(dir * 14 * scale, -10 * scale, dir * 40 * scale, -14 * scale, dir * 50 * scale, 0);
        ctx.bezierCurveTo(dir * 38 * scale, 14 * scale, dir * 14 * scale, 12 * scale, 0, 0);
        ctx.fillStyle = dir < 0 ? th.leaf : th.leaf2; ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(4 * dir, 0); ctx.lineTo(dir * 38 * scale, 0); ctx.stroke();
        ctx.restore();
      };
      leaf(-1, 1); leaf(1, 0.82);

      // body (gumdrop with living wobble)
      const pts = [], N = 72;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU;
        const ca = Math.cos(a), sa = Math.sin(a);
        let rx = 138, ry = sa > 0 ? 118 : 140;             // flatter bottom, domed top
        const flat = sa > 0 ? Math.pow(Math.abs(sa), 3) * 0.08 : 0;
        const wob = (Math.sin(a * 3 + t * 2.2) * 0.012 + Math.sin(a * 5 - t * 1.6) * 0.008) * (1 - this.sleep * 0.6);
        const ex = Math.sign(ca) * Math.pow(Math.abs(ca), 0.88), ey = Math.sign(sa) * Math.pow(Math.abs(sa), 0.92);
        pts.push([256 + ex * rx * (1 + wob + flat), 300 + ey * ry * (1 + wob)]);
      }
      const path = () => {
        ctx.beginPath();
        for (let i = 0; i < N; i++) {
          const p0 = pts[i], p1 = pts[(i + 1) % N];
          const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
          if (i === 0) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(p0[0], p0[1], mx, my);
        }
        const p0 = pts[0], p1 = pts[1];
        ctx.quadraticCurveTo(p0[0], p0[1], (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
        ctx.closePath();
      };
      const g = ctx.createRadialGradient(205, 215, 20, 256, 300, 210);
      g.addColorStop(0, th.body0); g.addColorStop(1, th.body1);
      path(); ctx.fillStyle = g; ctx.fill();
      // inner shading + rim light
      ctx.save(); path(); ctx.clip();
      const sh = ctx.createLinearGradient(0, 380, 0, 440); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(60,10,40,0.18)');
      ctx.fillStyle = sh; ctx.fillRect(0, 300, 512, 160);
      ctx.fillStyle = th.belly; ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.ellipse(256, 372, 82, 52, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.7; ctx.strokeStyle = th.rim; ctx.lineWidth = 10; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(256, 300, 118, Math.PI * 1.13, Math.PI * 1.36); ctx.stroke();
      ctx.globalAlpha = 0.9; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(180, 214, 10, 7, -0.6, 0, TAU); ctx.fill();
      ctx.restore();

      // face
      const fx = 256 + this.look.x * 22, fy = 296 + this.look.y * 14;
      // cheeks
      ctx.save(); ctx.globalAlpha = 0.42 + this.happy * 0.25; ctx.fillStyle = th.cheek;
      [-1, 1].forEach(d => { ctx.beginPath(); ctx.ellipse(fx + d * 72, fy + 34 - this.happy * 4, 20, 12, 0, 0, TAU); ctx.fill(); });
      ctx.restore();
      // eyes
      const open = clamp(1 - this.blink, 0.06, 1) * lerp(1, 0.08, this.sleep);
      const squint = this.happy * 0.45, wide = this.surprise * 0.25;
      [-1, 1].forEach(d => {
        const ex = fx + d * 46 + this.look.x * 6, ey = fy - 6 + this.look.y * 5;
        if (this.sleep > 0.55) { // closed, content
          ctx.strokeStyle = th.eye; ctx.lineWidth = 6; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(ex, ey - 4, 15, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); return;
        }
        if (squint > 0.3 && this.blink < 0.5) { // happy ^ ^ eyes
          ctx.save(); ctx.globalAlpha = clamp((squint - 0.3) / 0.15, 0, 1);
          ctx.strokeStyle = th.eye; ctx.lineWidth = 7; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(ex, ey + 8, 16, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); ctx.restore();
          if (squint > 0.44) return;
        }
        const rx = 19 * (1 + wide), ry = 26 * (1 + wide) * open * (1 - squint * 0.4);
        ctx.fillStyle = th.eye; ctx.beginPath(); ctx.ellipse(ex, ey, rx, Math.max(2, ry), 0, 0, TAU); ctx.fill();
        if (open > 0.4) {
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.ellipse(ex - 6 + this.look.x * 3, ey - 9 * open, 6.5, 7.5 * open, 0, 0, TAU); ctx.fill();
          ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.arc(ex + 7, ey + 9 * open, 3, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
        }
      });
      // mouth
      const mx = fx, my = fy + 40;
      const openAmt = clamp(this.happy * 1 + this.surprise * 0.8, 0, 1);
      if (this.surprise > 0.35 && this.happy < 0.5) {
        ctx.fillStyle = th.mouth; ctx.beginPath(); ctx.ellipse(mx, my + 2, 9, 11 * this.surprise + 2, 0, 0, TAU); ctx.fill();
      } else if (openAmt > 0.12) {
        const w = 22 + openAmt * 8, d = 6 + openAmt * 20;
        ctx.beginPath(); ctx.moveTo(mx - w, my - 2); ctx.quadraticCurveTo(mx, my + 4, mx + w, my - 2);
        ctx.quadraticCurveTo(mx + w * 0.8, my + d, mx, my + d + 2); ctx.quadraticCurveTo(mx - w * 0.8, my + d, mx - w, my - 2);
        ctx.closePath(); ctx.fillStyle = th.mouth; ctx.fill();
        ctx.save(); ctx.clip(); ctx.fillStyle = th.tongue; ctx.beginPath(); ctx.ellipse(mx, my + d + 4, w * 0.55, d * 0.55, 0, 0, TAU); ctx.fill(); ctx.restore();
      } else {
        const w = lerp(15, 7, this.sleep), curve = lerp(10, 3, this.sleep);
        ctx.strokeStyle = th.mouth; ctx.lineWidth = 5.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(mx - w, my); ctx.quadraticCurveTo(mx, my + curve, mx + w, my); ctx.stroke();
      }
      ctx.restore(); // body transform

      // particles
      for (const q of this.parts) {
        const k = q.life / q.max, a = Math.min(1, q.life * 6) * (1 - Math.pow(k, 2));
        ctx.save(); ctx.globalAlpha = a; ctx.translate(q.x, q.y); ctx.rotate(q.r * q.life);
        const sc = q.s * (q.k === 'z' ? lerp(0.7, 1.4, k) : Math.min(1, q.life * 5));
        ctx.scale(sc, sc);
        if (q.k === 'heart') {
          ctx.fillStyle = th.cheek; ctx.beginPath(); ctx.moveTo(0, 8);
          ctx.bezierCurveTo(-18, -4, -10, -18, 0, -9); ctx.bezierCurveTo(10, -18, 18, -4, 0, 8); ctx.fill();
        } else if (q.k === 'spark') {
          ctx.fillStyle = '#FFD166'; ctx.beginPath();
          for (let i = 0; i < 8; i++) { const r = i % 2 ? 4 : 12, a2 = (i / 8) * TAU; ctx.lineTo(Math.cos(a2) * r, Math.sin(a2) * r); }
          ctx.closePath(); ctx.fill();
        } else {
          ctx.fillStyle = th.eye; ctx.globalAlpha *= 0.8; ctx.font = '800 46px Inter, "Nunito", system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.fillText('z', 0, 0);
        }
        ctx.restore();
      }
      ctx.restore();
    }
  }

  const api = { Sim, THEMES };

  // ------------------------------------------------------------------ web component
  if (typeof HTMLElement !== 'undefined' && typeof customElements !== 'undefined' && !customElements.get('pip-mascot')) {
    class PipMascotEl extends HTMLElement {
      static get observedAttributes() { return ['theme', 'sleep-after']; }
      constructor() {
        super();
        const sh = this.attachShadow({ mode: 'open' });
        sh.innerHTML = '<style>:host{display:inline-block;width:200px;height:200px;touch-action:manipulation;cursor:pointer;-webkit-tap-highlight-color:transparent}canvas{width:100%;height:100%;display:block}</style><canvas part="canvas" role="img" aria-label="Animated mascot"></canvas>';
        this.cv = sh.querySelector('canvas');
        this.ctx = this.cv.getContext('2d');
        this.sim = this._makeSim();
        this._frame = this._frame.bind(this);
      }
      _makeSim() {
        const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        const sim = new Sim({ theme: this.getAttribute('theme') || 'peach', sleepAfter: Number(this.getAttribute('sleep-after') ?? 8), reducedMotion: reduced, seed: Math.floor(Math.random() * 1e9) });
        sim.onState = st => this.dispatchEvent(new CustomEvent('statechange', { detail: { state: st } }));
        return sim;
      }
      attributeChangedCallback(name, _o, v) {
        if (!this.sim) return;
        if (name === 'theme') this.sim.theme = THEMES[v] || THEMES.peach;
        if (name === 'sleep-after') this.sim.sleepAfter = Number(v);
      }
      get state() { return this.sim.state; }
      jump() { this.sim.press(256, 250); }
      sleep() { this.sim.goToSleep(); }
      wake() { this.sim.forceSleep = false; this.sim.wake(); }
      lookAt(x, y) { this.sim.lookAt(x, y); }
      _toDesign(e) { const r = this.cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 512, ((e.clientY - r.top) / r.height) * 512]; }
      connectedCallback() {
        const target = this.getAttribute('track') === 'window' ? window : this;
        this._move = e => { const [x, y] = this._toDesign(e); this.sim.setPointer(x, y); };
        this._leave = () => this.sim.clearPointer();
        this._down = e => { const [x, y] = this._toDesign(e); this.sim.setPointer(x, y); this.sim.press(x, y); this.dispatchEvent(new CustomEvent('tap')); };
        target.addEventListener('pointermove', this._move);
        this.addEventListener('pointerleave', this._leave);
        if (target === window) document.addEventListener('pointerleave', this._leave);
        this.addEventListener('pointerdown', this._down);
        this._target = target;
        this._ro = new ResizeObserver(() => this._resize()); this._ro.observe(this);
        this._resize();
        this._last = null; this._raf = requestAnimationFrame(this._frame);
      }
      disconnectedCallback() {
        cancelAnimationFrame(this._raf); this._ro && this._ro.disconnect();
        this._target.removeEventListener('pointermove', this._move);
        this.removeEventListener('pointerleave', this._leave);
        this.removeEventListener('pointerdown', this._down);
      }
      _resize() {
        const dpr = Math.min(devicePixelRatio || 1, 3), r = this.getBoundingClientRect();
        this.px = Math.max(1, Math.round(Math.min(r.width, r.height) * dpr));
        this.cv.width = this.cv.height = this.px;
      }
      _frame(ts) {
        const dt = this._last == null ? 1 / 60 : (ts - this._last) / 1000; this._last = ts;
        this.sim.update(dt);
        this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.clearRect(0, 0, this.px, this.px);
        this.sim.draw(this.ctx, this.px);
        this._raf = requestAnimationFrame(this._frame);
      }
    }
    customElements.define('pip-mascot', PipMascotEl);
    api.Element = PipMascotEl;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PipMascot = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
