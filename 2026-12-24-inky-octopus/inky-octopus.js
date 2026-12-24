/*!
 * <inky-octopus> — Inky, a shy little octopus with eight soft arms that trail, curl and reach.
 * Its eyes follow you, it changes colour with its mood, it squirts ink when you poke it, and it loves being stroked.
 * Canvas 2D, no dependencies, one file.
 *
 *   <script src="inky-octopus.js"></script>
 *   <inky-octopus style="width:320px;height:320px"></inky-octopus>
 *
 * Moods (like a Rive state machine): idle, curious (pointer near), startled (a tap or click), happy (stroke its head), asleep (left alone)
 * Attributes: mood="idle|happy|asleep" (holds that mood), sleep-after="14" (seconds; 0 = never), color="#FF7A66" (resting colour, hex),
 *             decorative (ignores input and is hidden from screen readers)
 * Properties: el.mood (what it is doing now)
 * Methods:    el.poke(), el.pet() (happy for a moment), el.sleep(), el.wake()
 * Events:     "moodchange" (detail.mood)
 * Transparent background, any box shape; looks at the pointer anywhere on the page. Honours prefers-reduced-motion.
 * The scene engine (InkyOctopus.Scene) also runs in Node with @napi-rs/canvas, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, PI = Math.PI, DEG = PI / 180;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const ap = (c, t, r, dt) => c + (t - c) * (1 - Math.exp(-r * dt));
  const wrap = a => { while (a > PI) a -= TAU; while (a < -PI) a += TAU; return a; };
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function parseHex(c) { const m = typeof c === 'string' && c.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i); if (!m) return null; const h = m[1].length === 3 ? m[1].split('').map(x => x + x).join('') : m[1]; return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }

  const MOODS = ['idle', 'curious', 'startled', 'happy', 'asleep'];
  const SKIN = { idle: [255, 122, 102], curious: [255, 112, 132], startled: [214, 200, 246], happy: [255, 164, 74], asleep: [166, 104, 208] };
  const DARK = [70, 20, 74], WHITE = [255, 255, 255], INKC = [74, 52, 146], EYE = [44, 22, 56];
  const VIEW = 222, CY = 4; // drawing units across the smaller side of the box; the character's middle sits CY below the head's centre
  const BEND = 27 * DEG;    // an arm never bends more sharply than this at one joint
  const N = 11, SEG = 6.3;  // joints per arm and their spacing
  // [x on the skirt, resting angle in degrees (90 = straight down), curl per joint, drawn behind?]
  const ARMS = [[-18, 143, 5, 1], [18, 37, -5, 1], [-26, 160, 12, 0], [26, 20, -12, 0], [-17, 126, 9, 0], [17, 54, -9, 0], [-6.5, 103, 6, 0], [6.5, 77, -6.5, 0]];

  class Scene {
    constructor(opts = {}) {
      this.reduced = !!opts.reduced; this.r = rng(opts.seed || 11); this.t = 0; this.setColor(opts.color); this.sleepAfter = opts.sleepAfter == null ? 14 : opts.sleepAfter;
      this.hold = null; this.mood = 'idle'; this.since = 9; this.quiet = 0; this.ptr = null; this.near = 0; this.petT = 0; this.happyT = 0;
      this.x = 0; this.y = 0; this.vx = 0; this.vy = 0; this.lean = 0; this.sq = 0; this.sv = 0; this.jet = 0; this.wait = -1; this.shut = 0; this.close = false;
      this.look = [0, 0]; this.lid = 0; this.wide = 0; this.joy = 0; this.zz = 0; this.blink = 2.4; this.bl = 0; this.reach = [0, 0]; this.wave = 0; this.curlUp = 0;
      this.skin = this._skin('idle').slice(); this.armSkin = ARMS.map(() => this.skin.slice());
      this.ink = []; this.bub = []; this.nextBub = 1.2;
      this.arms = ARMS.map((a, i) => ({ p: Array.from({ length: N }, () => [0, 0]), ph: i * 1.7 + this.r() * 1.2, sp: 0.9 + this.r() * 0.25 }));
      if (opts.mood) this.setMood(opts.mood, true);
      this._pose(0, true);
    }
    setColor(c) { this.base = parseHex(c); }
    _skin(m) { if (!this.base) return SKIN[m]; return m === 'idle' ? this.base : m === 'curious' ? mix(this.base, WHITE, 0.08) : m === 'startled' ? mix(this.base, [232, 226, 250], 0.72) : m === 'happy' ? mix(this.base, [255, 190, 90], 0.45) : mix(this.base, [96, 70, 170], 0.5); }
    _go(m) { if (m === this.mood) return; this.mood = m; this.since = 0; }
    setMood(m, jump) { // hold a mood (or release it with null)
      this.wait = -1; this.happyT = 0; this.hold = m === 'happy' || m === 'asleep' || m === 'idle' ? m : null; this._go(this.hold || 'idle'); this.quiet = 0;
      if (jump) { this.since = 9; this.skin = this._skin(this.mood).slice(); this.armSkin.forEach((_, i) => { this.armSkin[i] = this.skin.slice(); }); this.joy = this.mood === 'happy' ? 1 : 0; this.zz = this.mood === 'asleep' ? 1 : 0; this.curlUp = this.zz; this.shut = this.joy || this.zz; this.vx = this.vy = this.jet = 0; this._pose(0, true); }
    }
    setPointer(x, y) { // drawing units around the head's centre
      const p = this.ptr, mv = p ? Math.hypot(x - p[0], y - p[1]) : 0; this.ptr = [x, y];
      if (mv > 0.5 && Math.hypot(x, y) < 130) this.quiet = 0;
      if (p && mv < 40 && this.overHead(x, y) && this.mood !== 'startled') { this.petT = Math.min(170, this.petT + mv); if (this.petT > 95) { this.happyT = 1.9; this.quiet = 0; } }
    }
    clearPointer() { this.ptr = null; this.petT = 0; }
    overHead(x, y) { const dx = (x - this.x) / 46, dy = (y - this.y + 16) / 50; return dx * dx + dy * dy < 1; }
    hits(x, y) { return this.overHead(x, y) || this.arms.some(a => a.p.some(q => Math.hypot(q[0] - x, q[1] - y) < 11)); }
    pet() { if (this.hold) return; this.happyT = 2.4; this.quiet = 0; if (this.mood !== 'startled') this._go('happy'); }
    sleep() { if (this.hold) return; this.quiet = 1e6; this.happyT = 0; this.petT = 0; if (this.mood !== 'startled') this._go('asleep'); }
    wake() { this.quiet = 0; if (this.hold) return; if (this.mood === 'asleep') { this._go('idle'); this.sv += this.reduced ? 0 : 1.6; } }
    poke(x, y) { // it crouches for a moment, then shoots up and away, leaving a cloud of ink
      this.quiet = 0; this.happyT = 0; this.petT = 0; this._go('startled'); this.since = 0; this.bl = 0; this.blink = 2.4; this.from = [x == null ? 0 : clamp((x - this.x) / 40, -1, 1), 0];
      if (this.reduced) { this._inkCloud(5); return; }
      if (this.wait < 0) this.wait = 0.1; this.sv -= 2.6;
    }
    _inkCloud(n) { for (let i = 0; i < n; i++) { const a = PI / 2 + (this.r() - 0.5) * 2.5, s = 40 + this.r() * 130; this.ink.push({ x: this.x + (this.r() - 0.5) * 16, y: this.y + 32, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.6, r: 5 + this.r() * 5, g: 19 + this.r() * 17, age: -this.r() * 0.12, life: 1.7 + this.r() * 1.2, w: this.r() * TAU }); } const over = this.ink.length - 44; for (let i = 0; i < over; i++) { const o = this.ink[i]; o.life = Math.min(o.life, Math.max(0, o.age) + 0.35); } } // older ink thins out first
    update(dt) {
      dt = clamp(dt || 0, 0, 0.1); const red = this.reduced; this.since += dt; this.quiet += dt; this.petT = Math.max(0, this.petT - dt * 28); this.happyT -= dt;
      // mood
      const d = this.ptr ? Math.hypot(this.ptr[0] - this.x, this.ptr[1] - this.y) : 1e9;
      if (this.mood === 'startled' && (this.since < 1.9 || this.wait >= 0)) { /* still recovering */ }
      else if (this.hold) this._go(this.hold);
      else if (this.happyT > 0) this._go('happy');
      else if (this.sleepAfter > 0 && this.quiet > this.sleepAfter) this._go('asleep');
      else if (this.quiet >= 1e6) this._go('asleep');
      else { const h = this.ptr ? Math.hypot(this.ptr[0], this.ptr[1]) : 1e9; this._go(h < (this.mood === 'curious' ? 150 : 126) ? 'curious' : 'idle'); }
      const m = this.mood;
      if (this.wait >= 0) { this.wait -= dt; if (this.wait < 0) { this.vx = clamp(this.vx - this.from[0] * 95, -120, 120); this.vy = Math.min(this.vy, -205 * clamp((this.y + 46) / 40, 0.12, 1)); // the higher it already is, the smaller the hop
        this.jet = 1; this.sv += 4.2; this._inkCloud(17); for (let i = 0; i < 4; i++) this._bubble(1); } }
      let left = dt;
      while (left > 1e-6) {
        const q = Math.min(left, 1 / 120); left -= q; this.t += q; const t = this.t;
        // the body floats: a soft spring around a drifting home, so a jet carries it off and it sinks back
        const z = this.zz, near = m === 'curious' && this.ptr ? 1 : 0; this.near = ap(this.near, near, 4, q);
        const hx = red ? 0 : Math.sin(t * 0.43) * 5 * (1 - z) + (this.ptr ? clamp(this.ptr[0] * 0.07, -8, 8) * this.near : 0);
        const hy = red ? 0 : Math.sin(t * 1.25) * lerp(4, 2.4, z) + 13 * z + (this.ptr ? clamp(this.ptr[1] * 0.05, -6, 6) * this.near : 0) - this.joy * (0.5 - 0.5 * Math.cos(t * 9)) * 5;
        const k = red ? 60 : 15, c = red ? 15.5 : 5.4; this.vx += (k * (hx - this.x) - c * this.vx) * q; this.vy += (k * (hy - this.y) - c * this.vy + (this.y < -28 ? (-28 - this.y) * 260 : 0)) * q; this.vx += (Math.abs(this.x) > 22 ? (Math.sign(this.x) * 22 - this.x) * 120 : 0) * q; this.x += this.vx * q; this.y += this.vy * q;
        this.sv += (-170 * this.sq - 13 * this.sv) * q; this.sq += this.sv * q; this.sq = clamp(this.sq, -0.24, 0.26);
        this.jet = ap(this.jet, 0, this.vy < -20 ? 1.2 : 3.4, q);
        const wl = red ? 0 : clamp(this.vx * 0.0045, -0.3, 0.3) + (this.near * (this.ptr ? clamp(this.ptr[0] / 130, -1, 1) : 0)) * 0.1 + this.joy * Math.sin(t * 4.5) * 0.07 + z * 0.09; this.lean = ap(this.lean, wl, 7, q);
        this.joy = ap(this.joy, m === 'happy' ? 1 : 0, 8, q); this.zz = ap(this.zz, m === 'asleep' ? 1 : 0, m === 'asleep' ? 1.7 : 6, q); this.curlUp = ap(this.curlUp, m === 'asleep' ? 1 : 0, m === 'asleep' ? 1.2 : 3.6, q);
        this.shut = ap(this.shut, m === 'happy' || m === 'asleep' ? 1 : 0, m === 'asleep' ? 2 : 9, q);
        this.wide = ap(this.wide, m === 'startled' ? 1 : 0, m === 'startled' ? 26 : 5, q);
        for (let s = 0; s < 2; s++) { const side = s ? 1 : -1, rx = this.ptr ? this.ptr[0] - this.x - side * 26 : 0, ry = this.ptr ? this.ptr[1] - this.y - 27 : 0, want = m === 'curious' && this.ptr ? smooth((rx * side - 8) / 26) * smooth((122 - Math.hypot(rx, ry)) / 40) : 0; this.reach[s] = ap(this.reach[s], red ? 0 : want, 3.6, q); }
        this._pose(q);
      }
      // eyes
      const gx = m === 'startled' && this.ptr == null ? this.from[0] * 0.5 : this.ptr ? clamp((this.ptr[0] - this.x) / 60, -1, 1) : red ? 0 : clamp(Math.sin(this.t * 0.37) * 1.5, -0.7, 0.7) * smooth(Math.sin(this.t * 0.21) * 4), gy = this.ptr ? clamp((this.ptr[1] - this.y) / 60, -1, 1) : m === 'startled' ? 0.5 : 0;
      const gl = Math.hypot(gx, gy) > 1 ? 1 / Math.hypot(gx, gy) : 1; this.lt = [gx * gl, gy * gl]; this.look[0] = ap(this.look[0], gx * gl, 11, dt); this.look[1] = ap(this.look[1], gy * gl, 11, dt);
      this.blink -= dt; if (this.blink < 0) { this.bl = this.shut > 0.1 ? 0 : 1; this.blink = 2.2 + this.r() * 3.6; } if (this.bl > 0) this.bl = Math.max(0, this.bl - dt / 0.2);
      // colour washes over the head first, then arm by arm
      const want = this._skin(m), cr = m === 'startled' ? 13 : 4.2; for (let i = 0; i < 3; i++) this.skin[i] = ap(this.skin[i], want[i], cr, dt);
      this.armSkin.forEach((a, j) => { for (let i = 0; i < 3; i++) a[i] = ap(a[i], this.skin[i], 9 - j * 0.7, dt); });
      for (const o of this.ink) { o.age += dt; if (o.age < 0) continue; const f = Math.exp(-2.2 * dt); o.vx *= f; o.vy *= f; o.x += (o.vx + Math.sin(o.age * 1.7 + o.w) * 4) * dt; o.y += (o.vy - 2) * dt; }
      this.ink = this.ink.filter(o => o.age < o.life);
      if (!red) { this.nextBub -= dt; if (this.nextBub < 0) { this._bubble(0); this.nextBub = this.zz > 0.5 ? 1.5 : this.joy > 0.5 ? 0.35 : 2 + this.r() * 2.6; } }
      for (const b of this.bub) { b.age += dt; b.vy = ap(b.vy, -b.up, 3, dt); b.y += b.vy * dt; b.x += Math.sin(b.age * 3.4 + b.w) * 7 * dt; } this.bub = this.bub.filter(b => b.age < b.life);
    }
    _bubble(fast) { this.bub.push({ x: this.x + (this.r() - 0.5) * (fast ? 40 : 14) + (fast ? 0 : 6), y: this.y + (fast ? 26 : 12), vy: fast ? 20 : -6, up: 20 + this.r() * 16, r: 1.4 + this.r() * 2.4, age: 0, life: 2.6 + this.r() * 1.4, w: this.r() * TAU }); }
    get busy() {
      if (!this.reduced) return true; const w = this._skin(this.mood), m = this.mood; if (this.ink.length || this.bub.length || m === 'startled' || m === 'happy' && !this.hold || this.bl > 0) return true;
      if (this.lt && Math.abs(this.lt[0] - this.look[0]) + Math.abs(this.lt[1] - this.look[1]) > 0.01) return true;
      return Math.abs(this.vx) + Math.abs(this.vy) > 0.05 || this.skin.some((v, i) => Math.abs(v - w[i]) > 0.5) || [[this.zz, +(m === 'asleep')], [this.joy, +(m === 'happy')], [this.shut, +(m === 'asleep' || m === 'happy')]].some(([a, b]) => Math.abs(a - b) > 0.004) || this.wide > 0.004;
    }
    _local(x, y) { const sx = 1 - this.sq * 0.62, sy = 1 + this.sq, c = Math.cos(this.lean), s = Math.sin(this.lean), X = x * sx, Y = y * sy; return [this.x + X * c - Y * s, this.y + X * s + Y * c]; }
    // Arms: a flowing pose is worked out joint by joint, and every joint then drifts to its place, the tip slowest of all,
    // so arms trail behind the body and swing through when it stops.
    _pose(dt, snap) {
      const red = this.reduced, t = red ? 0 : this.t, z = red ? 0 : this.curlUp, joy = red ? 0 : this.joy, j = this.jet, dir = Math.atan2(-this.vy, -this.vx), sp = clamp(Math.hypot(this.vx, this.vy) / 120, 0, 1) * j;
      ARMS.forEach(([ax, deg, curl], i) => {
        const a = this.arms[i], side = ax < 0 ? -1 : 1, outer = i === 2 || i === 3, amp = lerp(lerp(8, 3, z), 3, j), breathe = Math.sin(t * 1.25 + 0.6) * 5 * (1 - z);
        let th = (deg + (side < 0 ? breathe : -breathe)) * DEG, [x, y] = this._local(ax, 27); a.p[0][0] = x; a.p[0][1] = y;
        th = lerp(th, (90 + (deg - 90) * 0.55) * DEG, z); // asleep: arms gather below and roll up at the ends
        const wv = outer ? joy : 0, rc = i === 2 ? this.reach[0] : i === 3 ? this.reach[1] : 0; if (wv > 0.01) th = lerp(th, (side < 0 ? 205 : -25) * DEG, wv);
        // reaching: the whole arm turns towards the pointer from its root and straightens, keeping a little curl at the tip
        let far = 1; if (rc > 0.004 && this.ptr) { const rx = this.ptr[0] - x, ry = this.ptr[1] - y; const aim = clamp(wrap(Math.atan2(ry, rx) + side * 0.16 - th), -75 * DEG, 75 * DEG); a.aim = a.aim == null || rc < 0.02 ? aim : a.aim + (aim - a.aim) * (1 - Math.exp(-7 * dt)); th += a.aim * rc; far = clamp(Math.hypot(rx, ry) / (SEG * (N - 1)), 0.4, 1); }
        let tx = x, ty = y, last = th, real = null;
        for (let k = 1; k < N; k++) {
          const u = k / (N - 1), w = Math.sin(t * 1.9 * a.sp - k * 0.55 + a.ph) * amp * (0.35 + u) * (1 - 0.55 * rc), bend = lerp(lerp(curl, curl * 0.45, wv), curl * (0.12 + 1.5 * smooth((u - far + 0.12) / 0.5)), rc);
          let ang = th + bend * lerp(0.35, 1.45, u) * (1 + z * 1.5) * DEG * k * 0.62 + w * DEG + wv * Math.sin(t * 9 - k * 0.45 + (side < 0 ? 0 : 1)) * 0.34 * u * side;
          if (sp > 0.01) ang += wrap(dir + (ax / 27) * -0.32 + w * DEG * 0.6 - ang) * sp * 0.88;
          if (k > 1) ang = last + clamp(wrap(ang - last), -BEND, BEND); last = ang; tx += Math.cos(ang) * SEG; ty += Math.sin(ang) * SEG;
          const p = a.p[k]; if (snap) { p[0] = tx; p[1] = ty; continue; }
          const e = red ? 1 - Math.exp(-12 * dt) : 1 - Math.exp(-lerp(34, 7.5, Math.sqrt(u)) * dt); p[0] += (tx - p[0]) * e; p[1] += (ty - p[1]) * e;
          // arms never stretch like rubber, and never fold
          const q = a.p[k - 1], dx = p[0] - q[0], dy = p[1] - q[1], L = clamp(Math.hypot(dx, dy), SEG * 0.84, SEG * 1.12); let h = Math.atan2(dy, dx); if (real != null) h = real + clamp(wrap(h - real), -BEND * 1.15, BEND * 1.15); real = h; p[0] = q[0] + Math.cos(h) * L; p[1] = q[1] + Math.sin(h) * L;
        }
      });
    }
    _arm(ctx, i) {
      const P = this.arms[i].p, back = ARMS[i][3], side = ARMS[i][0] < 0 ? -1 : 1, col = this.armSkin[i], L = [], R = [], rad = k => lerp(back ? 7.6 : 8.6, 2.1, Math.pow(k / (N - 1), 0.85)), Q = [];
      for (let k = 0; k < N; k++) { const a = P[Math.max(0, k - 1)], b = P[Math.min(N - 1, k + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, r = rad(k), nx = -dy / l, ny = dx / l; L.push([P[k][0] + nx * r, P[k][1] + ny * r]); R.push([P[k][0] - nx * r, P[k][1] - ny * r]); Q.push([nx, ny, r]); }
      const run = A => { for (let k = 1; k < A.length - 1; k++) ctx.quadraticCurveTo(A[k][0], A[k][1], (A[k][0] + A[k + 1][0]) / 2, (A[k][1] + A[k + 1][1]) / 2); ctx.lineTo(A[A.length - 1][0], A[A.length - 1][1]); };
      const body = back ? mix(col, DARK, 0.3) : mix(col, DARK, 0.06), tip = P[N - 1];
      ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]); run(L); const ta = Math.atan2(Q[N - 1][1], Q[N - 1][0]); ctx.arc(tip[0], tip[1], Q[N - 1][2], ta, ta + PI, true); const RR = R.slice().reverse(); run(RR); ctx.closePath();
      const g = ctx.createLinearGradient(P[0][0], P[0][1], P[N - 1][0], P[N - 1][1]); g.addColorStop(0, rgb(mix(body, DARK, 0.16))); g.addColorStop(0.45, rgb(body)); g.addColorStop(1, rgb(mix(body, WHITE, back ? 0.04 : 0.16)));
      ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = rgb(mix(col, DARK, 0.4), 0.35); ctx.lineWidth = 0.9; ctx.stroke(); if (back) return;
      ctx.fillStyle = rgb(mix(col, WHITE, 0.55), 0.75); // suckers on the inside of the curl
      for (let k = 3; k < N; k++) { const [nx, ny, r] = Q[k], s = side < 0 ? 1 : -1; ctx.beginPath(); ctx.arc(P[k][0] + nx * r * 0.42 * s, P[k][1] + ny * r * 0.42 * s, r * 0.33, 0, TAU); ctx.fill(); }
    }
    draw(ctx, W, H) {
      ctx.clearRect(0, 0, W, H); const S = Math.min(W, H) / VIEW; ctx.save(); ctx.translate(W / 2, H / 2 - CY * S); ctx.scale(S, S);
      const sk = this.skin, top = mix(sk, WHITE, 0.14), low = mix(sk, [214, 40, 110], 0.3 * (1 - this.wide * 0.8)), z = this.zz, joy = this.joy, red = this.reduced;
      for (const o of this.ink) if (o.age > 0) { const u = o.age / o.life, room = smooth((116 - o.y) / 46), r = o.r + o.g * (1 - Math.exp(-2.6 * o.age)) * lerp(0.5, 1, room), a = 0.62 * smooth(o.age / 0.1) * (1 - smooth((u - 0.25) / 0.75)) * room; if (a < 0.004) continue; const g = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, r); g.addColorStop(0, rgb(INKC, a)); g.addColorStop(0.62, rgb(INKC, a * 0.7)); g.addColorStop(1, rgb(INKC, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(o.x, o.y, r, 0, TAU); ctx.fill(); }
      // bubbles rise behind it, so they never cover the face
      for (const b of this.bub) { const u = b.age / b.life, a = smooth(u / 0.1) * (1 - smooth((u - 0.8) / 0.2)) * smooth((b.y + 101) / 16); ctx.strokeStyle = rgb([120, 190, 222], 0.9 * a); ctx.fillStyle = rgb([190, 232, 255], 0.2 * a); ctx.lineWidth = 0.9; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (1 + u * 0.3), 0, TAU); ctx.fill(); ctx.stroke(); ctx.fillStyle = rgb(WHITE, 0.8 * a); ctx.beginPath(); ctx.arc(b.x - b.r * 0.35, b.y - b.r * 0.4, b.r * 0.22, 0, TAU); ctx.fill(); }
      for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) this._arm(ctx, i);
      ctx.save(); ctx.translate(this.x, this.y); ctx.rotate(this.lean); ctx.scale(1 - this.sq * 0.62, 1 + this.sq);
      // head: a soft bulb that narrows at the eyes and flares into the skirt
      const puff = red ? 0 : Math.sin(this.t * 1.25 + 1) * 1.1 * (1 + z); const w = 42 + puff, hh = 63 + puff * 0.5;
      ctx.beginPath(); ctx.moveTo(-28, 13); ctx.bezierCurveTo(-32, 4, -w - 1, -8, -w, -27); ctx.bezierCurveTo(-w + 2, -51, -21, -hh, 0, -hh); ctx.bezierCurveTo(21, -hh, w - 2, -51, w, -27); ctx.bezierCurveTo(w + 1, -8, 32, 4, 28, 13);
      ctx.bezierCurveTo(33, 20, 37, 25, 34, 31); ctx.bezierCurveTo(27, 38, 20, 32, 13, 35); ctx.bezierCurveTo(7, 38, -7, 38, -13, 35); ctx.bezierCurveTo(-20, 32, -27, 38, -34, 31); ctx.bezierCurveTo(-37, 25, -33, 20, -28, 13); ctx.closePath();
      const g = ctx.createLinearGradient(-14, -hh, 10, 38); g.addColorStop(0, rgb(top)); g.addColorStop(0.55, rgb(sk)); g.addColorStop(1, rgb(low)); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = rgb(mix(sk, DARK, 0.4), 0.35); ctx.lineWidth = 0.9; ctx.stroke(); // a fine edge keeps it readable when it turns pale on a light page
      ctx.save(); ctx.clip(); // spots, shading and shine stay on the skin
      ctx.fillStyle = rgb(mix(sk, DARK, 0.22), 0.55); for (const [x, y, r] of [[22, -41, 6.4], [31, -27, 3.8], [15, -51, 3.2], [-33, -12, 4]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
      const sh = ctx.createRadialGradient(-20, -36, 20, -8, -24, 74); sh.addColorStop(0, 'rgba(90,10,80,0)'); sh.addColorStop(0.62, 'rgba(90,10,80,0)'); sh.addColorStop(1, 'rgba(90,10,80,0.24)'); ctx.fillStyle = sh; ctx.fillRect(-60, -80, 120, 130);
      ctx.fillStyle = 'rgba(255,255,255,0.42)'; ctx.save(); ctx.translate(-21, -41); ctx.rotate(-0.7); ctx.beginPath(); ctx.ellipse(0, 0, 10, 4.6, 0, 0, TAU); ctx.fill(); ctx.restore(); ctx.beginPath(); ctx.arc(-31.5, -27.5, 2.5, 0, TAU); ctx.fill();
      ctx.restore();
      // cheeks
      ctx.fillStyle = rgb([255, 74, 120], 0.2 + 0.32 * joy - 0.12 * this.wide); for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 24.5, 16.5, 5.4, 3.6, 0, 0, TAU); ctx.fill(); }
      // eyes
      const bl = this.bl > 0 ? Math.sin(this.bl * PI) : 0, shut = clamp(Math.max(this.shut, bl), 0, 1), er = 10.6 * (1 + 0.13 * this.wide), lx = this.look[0], ly = this.look[1];
      for (const s of [-1, 1]) {
        const ex = s * 13.6, ey = 2.5;
        ctx.fillStyle = rgb(mix(sk, DARK, 0.2), 0.5 * (1 - shut)); ctx.beginPath(); ctx.ellipse(ex, ey + 1.1, er + 0.7, er + 0.9, 0, 0, TAU); ctx.fill();
        const open = 1 - smooth(shut); // the lids close from above and below, like a real blink
        if (open > 0.03) {
          ctx.save(); ctx.beginPath(); ctx.ellipse(ex, ey, er, er * open, 0, 0, TAU); ctx.clip(); ctx.fillStyle = '#fff'; ctx.fillRect(ex - 14, ey - 14, 28, 28);
          const pr = lerp(6.5, 4, this.wide) * (1 + 0.1 * this.near), px = ex + lx * (er - pr) * 0.72, py = ey + ly * (er - pr) * 0.72; ctx.fillStyle = rgb(EYE); ctx.beginPath(); ctx.arc(px, py, pr, 0, TAU); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px - pr * 0.32, py - pr * 0.38, pr * 0.34, 0, TAU); ctx.fill(); ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.arc(px + pr * 0.36, py + pr * 0.38, pr * 0.16, 0, TAU); ctx.fill(); ctx.restore();
        }
        const line = smooth((shut - 0.84) / 0.16); // a closed eye: a happy arch, or a sleepy bowl
        if (line > 0.01) { const hap = joy / (joy + z + 0.02), bend = lerp(lerp(1.5, 5, z), -6.2, smooth(hap)), dn = 2.6 * smooth(hap); ctx.strokeStyle = rgb(EYE, line); ctx.lineWidth = 2.7; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(ex - 7.4, ey + dn); ctx.quadraticCurveTo(ex, ey + bend * 1.6 + dn, ex + 7.4, ey + dn); ctx.stroke(); }
      }
      // mouth: a small smile, a round "oh", or a wide open grin
      const oh = this.wide, op = Math.max(oh, joy); ctx.strokeStyle = rgb(EYE); ctx.fillStyle = rgb(mix(EYE, [150, 20, 60], 0.45)); ctx.lineWidth = 2.1; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const mw = lerp(lerp(4.4, 6.6, joy), 3, oh) * (1 - 0.35 * z), my = 16.6 + oh * 0.8, up = lerp(0, 2.6, oh), dn = lerp(lerp(3.2, 9, joy), 4.6, oh) * (1 - 0.5 * z);
      ctx.beginPath(); ctx.moveTo(-mw, my); ctx.quadraticCurveTo(0, my + dn, mw, my); if (op > 0.05) { ctx.quadraticCurveTo(0, my - up * 1.6 + (1 - op) * dn, -mw, my); ctx.closePath(); ctx.fill(); } ctx.stroke();
      ctx.restore();
      ctx.restore();
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, MOODS, VIEW, CY };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  class InkyOctopusElement extends HTMLElement {
    static get observedAttributes() { return ['mood', 'color', 'sleep-after', 'decorative']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:280px;height:280px;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;outline:none;border-radius:18px}:host(:focus-visible){box-shadow:0 0 0 2px var(--inky-focus-ring,#2F7FD1)}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas aria-hidden="true"></canvas>';
      this.canvas = this.shadowRoot.querySelector('canvas'); this.ctx = this.canvas.getContext('2d');
      this.scene = new Scene({ reduced: reducedQ ? reducedQ.matches : false, color: this.getAttribute('color'), mood: this.getAttribute('mood'), sleepAfter: this._sa() });
      this._raf = 0; this._visible = true; this._ran = false; this._mood = this.scene.mood; this._frame = this._frame.bind(this);
      this._pt = e => { const b = this.getBoundingClientRect(), S = Math.min(b.width, b.height) / VIEW || 1; return [(e.clientX - b.left - b.width / 2) / S, (e.clientY - b.top - b.height / 2) / S + CY]; };
      this._move = e => { if (!this._visible) return; const [x, y] = this._pt(e); this.scene.setPointer(x, y); this.style.cursor = e.pointerType === 'mouse' && this.scene.overHead(x, y) ? 'pointer' : ''; this._wake(); };
      this._key = e => { if (e.key !== 'Enter' && e.key !== ' ' || this.hasAttribute('decorative')) return; e.preventDefault(); if (!e.repeat) this.poke(); };
      this._down = e => { if (e.button > 0 || this.hasAttribute('decorative')) return; const [x, y] = this._pt(e); this.scene.setPointer(x, y); this._wake(); this._press = { x: e.clientX, y: e.clientY, t: performance.now(), hit: this.scene.hits(x, y) }; };
      this._click = e => { if (this.hasAttribute('decorative')) return; const p = this._press; this._press = null; const [x, y] = this._pt(e); if (p ? p.hit && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 10 : this.scene.hits(x, y) || !e.detail) { this.scene.poke(e.detail ? x : null, y); this._wake(); } }; // a stroke is not a poke
      this._gone = e => { if (e.type === 'pointercancel') this._press = null; if (e.type === 'pointerleave' || e.pointerType !== 'mouse') { this.scene.clearPointer(); this._wake(); } };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _sa() { const v = parseFloat(this.getAttribute('sleep-after')); return isNaN(v) ? 14 : v; }
    _fit() {
      const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return; const dpr = Math.min(window.devicePixelRatio || 1, 3), W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; } this._dpr = dpr; this._w = w; this._h = h; this._paint();
    }
    _paint() { if (!this._w) return; this.ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0); this.scene.draw(this.ctx, this._w, this._h); }
    connectedCallback() {
      if (Object.prototype.hasOwnProperty.call(this, 'mood')) { const v = this.mood; delete this.mood; this.mood = v; } // set before the script had loaded
      this._aria(); this.addEventListener('keydown', this._key); this.addEventListener('pointerdown', this._down); this.addEventListener('click', this._click);
      window.addEventListener('pointermove', this._move, { passive: true }); window.addEventListener('pointerup', this._gone); window.addEventListener('pointercancel', this._gone); document.documentElement.addEventListener('pointerleave', this._gone);
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => { this._fit(); this._wake(); }); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._fit(); this._wake();
    }
    disconnectedCallback() {
      this._connected = false; this._stop(); clearTimeout(this._nap); this._press = null; this.removeEventListener('keydown', this._key); this.removeEventListener('pointerdown', this._down); this.removeEventListener('click', this._click);
      window.removeEventListener('pointermove', this._move); window.removeEventListener('pointerup', this._gone); window.removeEventListener('pointercancel', this._gone); document.documentElement.removeEventListener('pointerleave', this._gone);
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis); if (this._ro) { this._ro.disconnect(); this._ro = null; } if (this._io) { this._io.disconnect(); this._io = null; }
      this.scene.clearPointer();
    }
    _aria() { // a small button you can poke, or a plain decoration
      const d = this.hasAttribute('decorative'), own = (k, v) => { if (!this.hasAttribute(k)) this.setAttribute(k, v); };
      if (d) { this.setAttribute('aria-hidden', 'true'); this.removeAttribute('role'); this.removeAttribute('tabindex'); } else { this.removeAttribute('aria-hidden'); own('role', 'button'); own('tabindex', '0'); own('aria-label', 'Inky, a little octopus. Press to poke it'); }
    }
    attributeChangedCallback(n, o, v) {
      if (o === v) return; if (n === 'decorative' && this._connected) this._aria(); if (n === 'mood') this.scene.setMood(v, !this._ran); if (n === 'color') { this.scene.setColor(v); if (!this._ran) this.scene.setMood(this.getAttribute('mood'), true); } if (n === 'sleep-after') this.scene.sleepAfter = this._sa();
      this._sync(); if (!this._ran) this._paint(); this._wake();
    }
    _sync() { if (this.scene.mood === this._mood) return; this._mood = this.scene.mood; if (this._connected) this.dispatchEvent(new CustomEvent('moodchange', { detail: { mood: this._mood }, bubbles: true })); }
    get mood() { return this.scene.mood; }
    set mood(m) { if (m == null) this.removeAttribute('mood'); else this.setAttribute('mood', m); }
    poke() { this.scene.poke(); this._sync(); this._wake(); }
    pet() { this.scene.pet(); this._sync(); this._wake(); }
    sleep() { this.scene.sleep(); this._sync(); this._wake(); }
    wake() { this.scene.wake(); this._sync(); this._wake(); }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _doze() { // reduced motion: nothing is drawn while it rests, so a timer sends it to sleep
      const s = this.scene; clearTimeout(this._nap); if (s.hold || !(s.sleepAfter > 0) || s.mood === 'asleep') return; this._nap = setTimeout(() => { if (this._raf || !this._connected) return; s.quiet = s.sleepAfter + 0.01; this._wake(); }, Math.max(0.2, s.sleepAfter - s.quiet) * 1000);
    }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) { this._raf = 0; this._ran = true; const dt = (now - this._last) / 1000; this._last = now; this.scene.update(dt); this._paint(); this._sync(); if (!this.scene.busy) { this._doze(); return; } this._raf = requestAnimationFrame(this._frame); }
  }
  InkyOctopusElement.Scene = Scene;
  root.InkyOctopus = InkyOctopusElement;
  if (!customElements.get('inky-octopus')) customElements.define('inky-octopus', InkyOctopusElement);
})(typeof window !== 'undefined' ? window : globalThis);
