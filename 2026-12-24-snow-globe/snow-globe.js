/*!
 * <snow-globe> — a little winter village under glass. Grab it and shake: the snow swirls up in the water,
 * hangs in the light of the windows and settles again on the roof, the trees and the ground.
 * One canvas, a few hundred flakes carried by moving water. No dependencies, one file.
 *
 *   <script src="snow-globe.js"></script>
 *   <snow-globe style="width:320px;height:320px"></snow-globe>
 *
 * Attributes: time="night | day" (changes softly), flakes="320" (60 to 700), lights="off", tag="Winter" (a few words on the base), decorative
 * Properties: el.time, el.lights (true / false)
 * Methods:    el.shake(strength = 1), el.tilt(x, y) (gravity from a phone's motion sensor, each -1..1; el.tilt() lets go)
 * Events:     "shake" each time it is shaken; "settled" when it has all come down again
 * CSS:        --globe-focus-ring
 * Touch:      drag to swing and shake it, tap for a quick shake, tap the cottage (or press L) to switch its lights.
 * Slows down to a few pictures a second when only stars and smoke move, rests by day with the lights off, pauses off screen, honours prefers-reduced-motion.
 * The scene engine (SnowGlobe.Scene) also runs in Node, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, PI = Math.PI;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const rgb = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
  // drawing units: the glass has radius 88 around 0,0; the base sits below it
  const VIEW = 264, OY = 14, R = 88, IN = 84.5;
  // ---- the village: ground line, cottage and trees, all in globe space ----
  const ground = x => 44 - 7 * Math.exp(-Math.pow((x + 26) / 34, 2)) - 4 * Math.exp(-Math.pow((x - 48) / 22, 2)) + 5 * Math.exp(-Math.pow((x - 16) / 13, 2)) + Math.pow(Math.abs(x) / 84, 4) * 3;
  const CX = -20, CW = 21, WALL = 17, ROOF = 21, EAVE = 6; // cottage: centre, half width, wall height, roof height, overhang
  const CY = ground(CX) + 3;
  const TREES = [{ x: 38, h: 47, w: 17, d: 0 }, { x: 58, h: 33, w: 13, d: 0.12 }, { x: -58, h: 40, w: 15, d: 0.08 }, { x: 24, h: 26, w: 10.5, d: 0.2 }];
  const PAL = {
    night: { top: [22, 30, 78], low: [92, 104, 176], hillA: [70, 84, 154], hillB: [100, 116, 184], snow: [214, 224, 250], shade: [140, 156, 214], tree: [28, 72, 88], wall: [176, 92, 84], roof: [92, 58, 92], flake: [255, 255, 255], glass: [190, 210, 255], star: 1 },
    day: { top: [126, 200, 236], low: [232, 246, 252], hillA: [176, 212, 234], hillB: [204, 228, 243], snow: [255, 255, 255], shade: [190, 212, 236], tree: [44, 124, 104], wall: [222, 106, 82], roof: [140, 74, 84], flake: [255, 255, 255], glass: [222, 240, 255], star: 0 },
  };
  const floor = (x, z) => ground(x) + (z > 0.34 ? Math.min((z - 0.34) * 44, Math.max(0, Math.sqrt(Math.max(0, 80 * 80 - x * x)) - ground(x))) : 0); // where a flake at depth z lies: the ones close to the glass come down in front
  const cap = (x, y, z) => { // what catches a flake that is falling past (x, y): the roof for those at its depth, or the ground
    const dx = Math.abs(x - CX), ry = CY - WALL - ROOF + (dx / (CW + EAVE)) * ROOF; return z > 0.3 && z < 0.62 && dx < CW + EAVE && y < ry + 5 ? ry - 1.2 : floor(x, z);
  };

  class Scene {
    constructor(o = {}) {
      this.reduced = !!o.reduced; this.t = 0; this.seed = 7; this.timeT = o.time === 'day' ? 1 : 0; this.day = this.dayP = this.timeT; this.lightT = o.lights === false ? 0 : 1; this.light = this.lightT; this.tag = o.tag || '';
      this.x = 0; this.y = 0; this.vx = 0; this.vy = 0; this.a = 0; this.av = 0; this.held = false; this.hx = 0; this.hy = 0; this.grav = null; this.gx = 0; this.gy = 1; this.jolt = 0; this.script = null;
      this.wx = 0; this.wy = 0; this.spin = 0; this.stir = 0; this.air = 0; this.events = []; this.calm = 0; this.stirred = false; this.smoke = 0; this.setFlakes(o.flakes || 320);
    }
    _rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
    setFlakes(n) {
      n = clamp(Math.round(n) || 320, 60, 700); this.n = n; const old = this.f || []; this.f = Array.from({ length: n }, (_, i) => old[i] || (() => { const z = this._rnd(), f = { z, r: lerp(0.75, 1.75, Math.pow(this._rnd(), 1.6)) * lerp(0.8, 1.15, z), s: this._rnd() * 99, w: lerp(0.8, 1.25, this._rnd()), vx: 0, vy: 0, on: true, fade: 1, x: 0, y: 0, out: 0 }; this._lay(f); return f; })()); for (const f of old.slice(n)) if (!f.on) { f.die = true; this.f.push(f); }
    }
    _lay(f) { for (let k = 0; k < 9; k++) { f.x = lerp(-76, 76, this._rnd()); f.y = cap(f.x, this._rnd() < 0.5 ? -99 : 99, f.z); if (Math.hypot(f.x, f.y) < IN - 3) break; } f.on = true; f.vx = f.vy = 0; f.fade = 0; }
    setTime(v, jump) { this.timeT = v === 'day' ? 1 : 0; if (jump) this.day = this.dayP = this.timeT; } setLights(on, jump) { this.lightT = on ? 1 : 0; if (jump) this.light = this.lightT; }
    hits(x, y) { return Math.hypot(x - this.x, y - this.y) < R + 2 || Math.abs(x - this.x) < 66 && y - this.y > 60 && y - this.y < 108; }
    house(x, y) { const c = Math.cos(-this.a), s = Math.sin(-this.a), dx = x - this.x, dy = y - this.y - 100, X = dx * c - dy * s, Y = dx * s + dy * c + 100; return Math.abs(X - CX) < CW + 5 && Y > CY - WALL - ROOF - 4 && Y < CY + 3; }
    grab() { this.held = true; this.script = null; this.hx = 0; this.hy = 0; this.bx = this.x; this.by = this.y; } pull(dx, dy) { const k = 21, d = Math.hypot(dx, dy) || 1, m = (k * (1 - Math.exp(-d / 46))) / d; this.hx = this.bx + dx * m; this.hy = Math.min(3, this.by + dy * m); } release() { this.held = false; }
    shake(p = 1, quiet) { p = clamp(+p || 1, 0.25, 2); if (this.held) return; if (!quiet) { this.events.push('shake'); this.told = true; } if (this.reduced) { this._kick(0.7 * p); return; } const s = this.script; if (s) { s.end = s.t + 0.75; s.p = Math.min(1.6, Math.max(s.p, p) + 0.15); } else this.script = { t: 0, p, end: 0.95 }; } // shaking on keeps the swing going
    tilt(x, y) { const X = +x, Y = +y; this.grav = x == null || !isFinite(X) || !isFinite(Y) ? null : [clamp(X, -1, 1), clamp(Y, -1, 1)]; }
    _kick(p) { // reduced motion: the globe stays still, the snow lifts gently
      for (const f of this.f) if (f.on && this._rnd() < 0.55 * p + 0.15) { f.on = false; f.x += (this._rnd() - 0.5) * 20; f.y = lerp(-60, 30, this._rnd()); const d = Math.hypot(f.x, f.y); if (d > IN - 4) { f.x *= (IN - 6) / d; f.y *= (IN - 6) / d; } f.fade = 0; } this._stirred();
    }
    _stirred() { if (!this.stirred) { this.stirred = true; if (!this.told && !this.hush) this.events.push('shake'); this.told = this.hush = false; } this.calm = 0; }
    get busy() { return this.held || this.script || this.air > 0 || this.grav && !this.reduced || Math.abs(this.x) + Math.abs(this.y) > 0.03 || Math.abs(this.vx) + Math.abs(this.vy) > 0.2 || Math.abs(this.a) > 0.0004 || Math.abs(this.av) > 0.002 || this.stirred || this.melt || this.dayP !== this.timeT || Math.abs(this.light - this.lightT) > 0.004 || !this.still; }
    get still() { return this.reduced || this.timeT === 1 && !this.lightT; } // by day with the lights off nothing moves; otherwise the stars twinkle and the chimney smokes
    get lazy() { return !this.held && !this.script && this.air === 0 && !this.melt && this.dayP === this.timeT && !this.grav && Math.abs(this.vx) + Math.abs(this.vy) + Math.abs(this.x) < 0.3; } // only the small things move: fewer pictures will do
    update(dt) { dt = clamp(dt || 0, 0, 0.1); let left = dt; while (left > 1e-6) { const q = Math.min(left, 1 / 90); left -= q; this._step(q); } const e = this.events; this.events = []; return e; }
    _step(q) {
      this.t += q; const t = this.t, red = this.reduced, ap = (c, g, r) => c + (g - c) * (1 - Math.exp(-r * q)); this.dayP += clamp(this.timeT - this.dayP, -q / 1.5, q / 1.5); this.day = smooth(this.dayP); this.light = ap(this.light, this.lightT, 9);
      // ---- the globe on its spring; it leans into the pull ----
      let tx = 0, ty = 0, ta = 0; if (this.held) { tx = this.hx; ty = this.hy; } else if (this.script) { const s = this.script; s.t += q; const e = smooth(s.t / 0.3) * smooth((s.end - s.t) / 0.45); tx = Math.sin(s.t * TAU * 3.2) * 19 * Math.min(1.12, s.p) * e; ty = -Math.abs(Math.sin(s.t * TAU * 1.6)) * 7 * s.p * e; if (s.t >= s.end) { this.script = null; this.told = false; } }
      if (red) { this.x = this.y = this.a = 0; this.vx = this.vy = this.av = 0; } else {
        const k = this.held || this.script ? 620 : 210, c = this.held || this.script ? 40 : 15, vx0 = this.vx, vy0 = this.vy, av0 = this.av; this.vx += (k * (tx - this.x) - c * this.vx) * q; this.vy += (k * (ty - this.y) - c * this.vy) * q; this.x += this.vx * q; this.y += this.vy * q; ta = clamp(this.x * 0.0095 + this.vx * 0.0002, -0.21, 0.21);
        this.av += (170 * (ta - this.a) - 15 * this.av) * q; this.a += this.av * q;
        // the glass moves, the water lags behind: seen from inside it rushes the other way, and it swirls
        const ax = clamp((this.vx - vx0) / q, -9000, 9000), ay = clamp((this.vy - vy0) / q, -9000, 9000); this.wx = clamp(this.wx - ax * q * 0.62, -190, 190); this.wy = clamp(this.wy - ay * q * 0.62, -190, 190); this.spin = clamp(this.spin - (this.av - av0) * 0.9 + (this.vx - vx0) * 0.0032, -3.4, 3.4);
      }
      const jolt = Math.hypot(this.wx, this.wy); this.stir = Math.max(ap(this.stir, 0, 0.62), Math.min(1, jolt / 95)); this.wx = ap(this.wx, 0, 4.2); this.wy = ap(this.wy, 0, 4.2); this.spin = ap(this.spin, 0, 0.8);
      const gT = this.grav || [Math.sin(-this.a) * 0, 1], ca = Math.cos(-this.a), sa = Math.sin(-this.a), g0 = gT[0] * ca - gT[1] * sa, g1 = gT[0] * sa + gT[1] * ca; this.gx = ap(this.gx, g0, 8); this.gy = ap(this.gy, g1, 8);
      let air = 0; const st = this.stir, lift = st > 0.3 && !red;
      for (const f of this.f) {
        if (f.on) { const loose = this.grav && !red ? Math.max(0, 0.4 - this.gy) + Math.max(0, Math.abs(this.gx) - 0.55) : 0; if (lift && this._rnd() < q * 9 * (st - 0.2)) { f.on = false; f.fade = 0; f.vx = this.wx * 0.5 + (this._rnd() - 0.5) * 60; f.vy = -30 - 130 * this._rnd() * st; f.y -= 1; } else if (loose && this._rnd() < q * 2.2 * loose) { f.on = false; f.fade = 0; f.y -= 1; } else { f.fade = Math.max(0, f.fade - q * 3.6); continue; } } // on the ground it melts into the white
        air++; f.fade = clamp(f.fade + q * (f.die ? -2.5 : red ? 1.7 : 5), 0, 1); const s = f.s, calm = 1 - st, term = (9.5 + 6.5 * f.r * f.w) * (1 - 0.62 * st), sw = 7.5 * (0.5 + calm * 0.5);
        // water: the slosh, a slow swirl round the middle, small eddies; then the flake's own fall
        const roll = 92 * st * (0.5 + 0.5 * f.w), px = (f.x / IN) * PI, py = (f.y / IN) * PI * 0.5; const ux = this.wx * 0.8 - f.y * this.spin + Math.sin(px) * Math.sin(py) * -roll + Math.sin(f.y * 0.055 + t * 1.3 + s) * (5 + 40 * st) + Math.sin(t * 0.9 * f.w + s) * sw + this.gx * term, uy = this.wy * 0.8 + f.x * this.spin + Math.cos(f.x * 0.06 - t * 1.1 + s * 1.7) * (2.5 + 40 * st) + this.gy * term - Math.cos(px) * Math.cos(py) * roll, k = 1 - Math.exp(-5.5 * q);
        f.vx += (ux - f.vx) * k; f.vy += (uy - f.vy) * k; f.x += f.vx * q; f.y += f.vy * q; const d = Math.hypot(f.x, f.y), m = IN - f.r - (this.grav ? ((f.s * 7.3) % 1) * 11 : 0);
        if (d > m) { const nx = f.x / d, ny = f.y / d, vn = f.vx * nx + f.vy * ny; f.x = nx * m; f.y = ny * m; if (vn > 0) { f.vx -= vn * nx * 1.25; f.vy -= vn * ny * 1.25; } }
        if (f.vy > 0 && st < 0.42) { const c = cap(f.x, f.y, f.z); if (f.y >= c) { f.y = c; if (this.gy < 0.4) f.vy = 0; else { f.on = true; f.vx = f.vy = 0; } } } else { const c = floor(f.x, f.z); if (f.y > c) { f.y = c; f.vy *= -0.3; } }
      }
      if (this.f.length > this.n) this.f = this.f.filter(f => !f.die || !f.on && f.fade > 0); this.air = air; if (air > this.n * 0.12) this._stirred(); if (this.stirred && air === 0) { this.calm += q; if (this.calm > 0.2) { this.stirred = false; this.events.push('settled'); } }
      this.depth = ap(this.depth == null ? 1 : this.depth, 1 - Math.min(1, air / this.n), 1.6); this.melt = this.f.some(f => f.on && f.fade > 0);
    }
    // ---- drawing ----
    _pal() { const o = {}; for (const k in PAL.night) o[k] = Array.isArray(PAL.night[k]) ? mix(PAL.night[k], PAL.day[k], this.day) : lerp(PAL.night[k], PAL.day[k], this.day); return o; }
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h); const S = Math.min(w, h) / VIEW, C = this._pal(), day = this.day, li = this.light * lerp(1, 0.55, day); ctx.save(); ctx.translate(w / 2, h / 2 - OY * S); ctx.scale(S, S); ctx.lineJoin = 'round';
      // shadow on the table: smaller and softer while it is lifted
      const up = clamp(-this.y / 30, 0, 1); ctx.fillStyle = 'rgba(16,14,40,0.10)'; for (const [k, o] of [[1.12, 0], [1, 1], [0.86, 2]]) { ctx.beginPath(); ctx.ellipse(this.x * 0.85, 117 - o * 0.5, 64 * k * (1 - up * 0.12), 6.5 * k * (1 - up * 0.2), 0, 0, TAU); ctx.fill(); }
      ctx.translate(this.x, this.y + 100); ctx.rotate(this.a); ctx.translate(0, -100);
      // ---- inside the glass ----
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, R - 1, 0, TAU); ctx.clip(); let g = ctx.createLinearGradient(0, -R, 0, 52); g.addColorStop(0, rgb(C.top)); g.addColorStop(1, rgb(C.low)); ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
      const par = clamp(this.a * 22 + this.x * 0.1, -9, 9); // things further away move less
      if (C.star > 0.01) for (let i = 0; i < 26; i++) { const x = Math.sin(i * 12.9) * 76 + par * 0.2, y = -78 + ((i * 37) % 71), tw = this.reduced ? 0.7 : 0.55 + 0.45 * Math.sin(this.t * (0.8 + (i % 5) * 0.3) + i * 2); ctx.fillStyle = rgb([255, 250, 230], C.star * tw * 0.9); ctx.beginPath(); ctx.arc(x, y, 0.5 + (i % 3) * 0.28, 0, TAU); ctx.fill(); }
      // moon and sun share the same sky: one goes down as the other comes up
      const mx = 40 + par * 0.25, sy = lerp(52, -44, smooth((day - 0.42) / 0.58)), my = lerp(-46, 54, smooth(day / 0.58)), sunny = smooth((day - 0.35) / 0.4), moony = 1 - smooth((day - 0.3) / 0.35); // one has set before the other comes up
      g = ctx.createRadialGradient(mx, my, 6, mx, my, 34); g.addColorStop(0, `rgba(255,244,214,${0.4 * moony})`); g.addColorStop(1, 'rgba(255,244,214,0)'); ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R); ctx.fillStyle = rgb([255, 246, 222], moony); ctx.beginPath(); ctx.arc(mx, my, 10.5, 0, TAU); ctx.fill(); ctx.fillStyle = rgb([232, 214, 190], 0.75 * moony); for (const [a, b, c] of [[-3.4, -2.6, 2.3], [3.2, 2.6, 1.8], [-1.6, 4.6, 1.2], [4.4, -3.8, 1.1]]) { ctx.beginPath(); ctx.arc(mx + a, my + b, c, 0, TAU); ctx.fill(); }
      if (sunny > 0.01) { g = ctx.createRadialGradient(mx, sy, 5, mx, sy, 40); g.addColorStop(0, `rgba(255,236,170,${0.75 * sunny})`); g.addColorStop(1, 'rgba(255,236,170,0)'); ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R); ctx.fillStyle = rgb([255, 222, 120], sunny); ctx.beginPath(); ctx.arc(mx, sy, 11, 0, TAU); ctx.fill(); }
      for (const [c, y0, am, fr, ph, p] of [[C.hillA, 14, 13, 0.034, 1.1, 0.35], [C.hillB, 27, 9, 0.047, 3.4, 0.6]]) { ctx.beginPath(); ctx.moveTo(-R, R); for (let x = -R; x <= R; x += 4) ctx.lineTo(x, y0 - am * Math.sin((x - par * p) * fr + ph) - 3 * Math.sin(x * 0.11 + ph)); ctx.lineTo(R, R); ctx.closePath(); ctx.fillStyle = rgb(c); ctx.fill(); }
      const flakes = (lo, hi) => { for (const [a0, a1, al] of [[0.02, 0.25, 0.14], [0.25, 0.5, 0.38], [0.5, 0.75, 0.62], [0.75, 0.95, 0.85], [0.95, 1.01, 1]]) { ctx.beginPath(); for (const f of this.f) { if (f.z < lo || f.z >= hi || f.fade < a0 || f.fade >= a1) continue; const dp = lerp(0.72, 1.12, f.z); ctx.moveTo(f.x + f.r * dp, f.y); const v = Math.hypot(f.vx, f.vy), e = Math.min(1.55, 1 + v / 190); ctx.ellipse(f.x, f.y, f.r * dp * e, (f.r * dp) / Math.sqrt(e), Math.atan2(f.vy, f.vx), 0, TAU); } ctx.fillStyle = rgb(mix(C.flake, C.top, lo < 0.3 ? 0.18 : 0), al * (lo < 0.3 ? 0.75 : 0.95)); ctx.fill(); } };
      flakes(0, 0.34); const D = this.depth == null ? 1 : this.depth;
      for (const T of [TREES[3], TREES[2], TREES[1], TREES[0]]) this._tree(ctx, T, C, D);
      this._cottage(ctx, C, li, D);
      // the ground: thicker when the snow is down
      ctx.beginPath(); ctx.moveTo(-R, R); for (let x = -R; x <= R; x += 3) ctx.lineTo(x, ground(x) - 1.6 * D + 0.6); ctx.lineTo(R, R); ctx.closePath(); g = ctx.createLinearGradient(0, 34, 0, 88); g.addColorStop(0, rgb(C.snow)); g.addColorStop(1, rgb(C.shade)); ctx.fillStyle = g; ctx.fill();
      ctx.fillStyle = rgb(C.shade, 0.45); for (const T of TREES) { ctx.beginPath(); ctx.ellipse(T.x + 5, ground(T.x) + 5, T.w * 1.05, 2.6, 0.05, 0, TAU); ctx.fill(); } // tree shadows
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; g = ctx.createRadialGradient(CX, CY + 5, 2, CX, CY + 5, 34); g.addColorStop(0, rgb([255, 170, 70], 0.34 * li * (1 - day * 0.8))); g.addColorStop(1, 'rgba(255,170,70,0)'); ctx.fillStyle = g; ctx.scale(1, 1); ctx.fillRect(-R, CY - 3, 2 * R, 40); ctx.restore(); // light from the windows on the snow
      ctx.strokeStyle = rgb(mix(C.shade, C.snow, 0.25)); ctx.lineWidth = 4.2; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(CX + 3, CY + 2.5); ctx.bezierCurveTo(CX + 8, CY + 14, CX + 26, CY + 10, CX + 24, CY + 32); ctx.stroke(); // a path to the door
      this._snowman(ctx, C); flakes(0.34, 0.8);
      // big flakes close to the glass
      flakes(0.8, 1.01);
      // depth: the edge of the glass bends the light
      g = ctx.createRadialGradient(0, 0, R * 0.66, 0, 0, R); g.addColorStop(0, rgb(C.top, 0)); g.addColorStop(0.72, rgb(mix(C.top, [8, 12, 44], 0.4 * (1 - day)), 0.2)); g.addColorStop(1, rgb(mix(C.top, [8, 12, 44], 0.45 * (1 - day)), 0.62)); ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R); ctx.restore();
      // ---- glass ----
      ctx.lineWidth = 2; ctx.strokeStyle = rgb(C.glass, 0.75); ctx.beginPath(); ctx.arc(0, 0, R - 1, 0, TAU); ctx.stroke(); ctx.lineCap = 'round'; const hl = this.a * 0.8; // the reflections stay with the room, not with the globe
      ctx.save(); ctx.rotate(-hl); ctx.strokeStyle = 'rgba(255,255,255,0.62)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, R - 11, PI * 1.08, PI * 1.33); ctx.stroke(); ctx.lineWidth = 4.4; ctx.beginPath(); ctx.arc(0, 0, R - 11, PI * 1.385, PI * 1.41); ctx.stroke(); ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, R - 8, PI * 0.1, PI * 0.3); ctx.stroke(); ctx.restore();
      this._base(ctx, C); ctx.restore();
    }
    _tree(ctx, T, C, D) {
      const y = ground(T.x) + 2, c = mix(C.tree, C.hillB, T.d), n = 3, sw = this.reduced ? 0 : (this.wx * 0.012 + Math.sin(this.t * 0.9 + T.x) * 0.25); ctx.fillStyle = rgb(mix([96, 62, 60], C.tree, 0.25)); ctx.fillRect(T.x - T.w * 0.12, y - T.h * 0.14, T.w * 0.24, T.h * 0.16);
      for (let i = 0; i < n; i++) { const u = i / n, by = y - T.h * (0.1 + 0.27 * i), ty = y - T.h * (0.1 + 0.27 * i + 0.44 - 0.02 * i), w = T.w * (1 - 0.27 * i), dx = sw * i * 0.6, tx = T.x + sw * (i + 1) * 0.7; const p = () => { ctx.beginPath(); ctx.moveTo(tx, ty); ctx.quadraticCurveTo(T.x + dx + w * 0.42, by - T.h * 0.12, T.x + dx + w, by); ctx.quadraticCurveTo(T.x + dx, by + T.h * 0.055, T.x + dx - w, by); ctx.quadraticCurveTo(T.x + dx - w * 0.42, by - T.h * 0.12, tx, ty); ctx.closePath(); }; p(); ctx.fillStyle = rgb(mix(c, [0, 10, 30], 0.12 * (n - 1 - i))); ctx.fill();
        ctx.save(); p(); ctx.clip(); ctx.fillStyle = rgb([6, 18, 40], 0.14); ctx.fillRect(T.x + dx + w * 0.12, ty, w, T.h); ctx.fillStyle = rgb(C.snow, 0.96); const sh = T.h * (0.1 + 0.075 * D); ctx.beginPath(); ctx.moveTo(tx - w, ty - 4); ctx.lineTo(tx + w, ty - 4); ctx.lineTo(tx + w * 0.55, ty + sh); ctx.quadraticCurveTo(tx + w * 0.26, ty + sh * 0.72, tx + w * 0.1, ty + sh * 1.12); ctx.quadraticCurveTo(tx - w * 0.12, ty + sh * 0.74, tx - w * 0.24, ty + sh * 1.05); ctx.quadraticCurveTo(tx - w * 0.4, ty + sh * 0.8, tx - w * 0.6, ty + sh); ctx.closePath(); ctx.fill(); ctx.restore(); void u; }
    }
    _cottage(ctx, C, li, D) {
      const x0 = CX - CW, x1 = CX + CW, y = CY, yt = y - WALL, ap = yt - ROOF, ex = CW + EAVE; // chimney and smoke first
      if (!this.reduced) for (let i = 0; i < 4; i++) { const u = (this.t * 0.16 + i / 4) % 1, a = Math.sin(u * PI) * 0.34 * li; ctx.fillStyle = rgb(mix(C.snow, C.low, 0.3), a); ctx.beginPath(); ctx.arc(CX + 11.5 + Math.sin(u * 4 + i) * 3 + u * 6, ap + 4 - u * 25, 1.8 + u * 4.2, 0, TAU); ctx.fill(); }
      ctx.fillStyle = rgb(mix(C.wall, [40, 20, 50], 0.3)); ctx.fillRect(CX + 8, ap + 3.5, 7, 13); ctx.fillStyle = rgb(C.snow); ctx.beginPath(); ctx.roundRect(CX + 7, ap + 2.2 - 1.2 * D, 9, 2.4 + 1.2 * D, 1.4); ctx.fill();
      const wall = ctx.createLinearGradient(x0, 0, x1, 0); wall.addColorStop(0, rgb(mix(C.wall, [255, 255, 255], 0.08))); wall.addColorStop(1, rgb(mix(C.wall, [40, 20, 50], 0.2))); ctx.fillStyle = wall; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0, yt - 4); ctx.lineTo(CX, ap + 1); ctx.lineTo(x1, yt - 4); ctx.lineTo(x1, y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = rgb(mix(C.wall, [40, 20, 50], 0.34), 0.5); ctx.lineWidth = 0.6; for (let k = 1; k < 5; k++) { ctx.beginPath(); ctx.moveTo(x0, y - k * 3.6); ctx.lineTo(x1, y - k * 3.6); ctx.stroke(); }
      const warm = mix(mix(C.top, [60, 50, 80], 0.4), [255, 206, 110], this.light), pane = (x, yy, w, h, r) => { if (li > 0.02) { const g = ctx.createRadialGradient(x, yy, 1, x, yy, 15); g.addColorStop(0, rgb([255, 190, 90], 0.42 * li * (1 - this.day * 0.7))); g.addColorStop(1, 'rgba(255,190,90,0)'); ctx.fillStyle = g; ctx.fillRect(x - 15, yy - 15, 30, 30); } ctx.fillStyle = rgb([252, 240, 226]); ctx.beginPath(); ctx.roundRect(x - w / 2 - 1, yy - h / 2 - 1, w + 2, h + 2, r + 0.8); ctx.fill(); ctx.fillStyle = rgb(warm); ctx.beginPath(); ctx.roundRect(x - w / 2, yy - h / 2, w, h, r); ctx.fill(); ctx.strokeStyle = rgb([252, 240, 226]); ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(x, yy - h / 2); ctx.lineTo(x, yy + h / 2); ctx.moveTo(x - w / 2, yy); ctx.lineTo(x + w / 2, yy); ctx.stroke(); };
      pane(CX - 12, y - 9, 7, 7.4, 0.8); pane(CX, yt - 6, 6, 6, 3);
      ctx.fillStyle = rgb([252, 240, 226]); ctx.beginPath(); ctx.roundRect(CX - 1.2, y - 14, 9.4, 14.5, [4.7, 4.7, 0, 0]); ctx.fill(); ctx.fillStyle = rgb(mix([54, 108, 112], [40, 20, 50], 0.1)); ctx.beginPath(); ctx.roundRect(CX - 0.1, y - 12.8, 7.2, 13.3, [3.6, 3.6, 0, 0]); ctx.fill(); ctx.fillStyle = rgb([255, 214, 120]); ctx.beginPath(); ctx.arc(CX + 5.6, y - 5.8, 0.8, 0, TAU); ctx.fill(); ctx.strokeStyle = rgb([214, 70, 76]); ctx.lineWidth = 1.1; ctx.beginPath(); ctx.arc(CX + 3.5, y - 8.6, 1.7, 0, TAU); ctx.stroke(); // door with a wreath
      pane(CX + 14.5, y - 9, 6, 7.4, 0.8);
      // roof: two boards under a quilt of snow that thins out while the flakes are up
      ctx.strokeStyle = rgb(C.roof); ctx.lineWidth = 3.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(CX - ex, yt + 0.8); ctx.lineTo(CX, ap); ctx.lineTo(CX + ex, yt + 0.8); ctx.stroke(); const th = lerp(1.8, 5.2, D); ctx.fillStyle = rgb(C.snow); ctx.beginPath(); ctx.moveTo(CX - ex - 1.4, yt + 0.6); ctx.quadraticCurveTo(CX - ex - 2, yt - th * 0.7, CX - ex + 3, yt - 3.6 - th * 0.62); ctx.lineTo(CX - 2.5, ap - th * 0.86); ctx.quadraticCurveTo(CX, ap - th * 1.15 - 0.6, CX + 2.5, ap - th * 0.86); ctx.lineTo(CX + ex - 3, yt - 3.6 - th * 0.62); ctx.quadraticCurveTo(CX + ex + 2, yt - th * 0.7, CX + ex + 1.4, yt + 0.6); ctx.quadraticCurveTo(CX + ex - 2, yt + 1.5, CX + ex - 5, yt - 3); ctx.lineTo(CX, ap + 0.8); ctx.lineTo(CX - ex + 5, yt - 3); ctx.quadraticCurveTo(CX - ex + 2, yt + 1.5, CX - ex - 1.4, yt + 0.6); ctx.closePath(); ctx.fill();
    }
    _snowman(ctx, C) {
      const x = 12, y = ground(12) + 2.5, s = this.reduced ? 0 : clamp(this.wx * 0.0022 + this.av * 0.05, -0.16, 0.16); ctx.save(); ctx.translate(x, y); ctx.rotate(s); const ball = (yy, r) => { const g = ctx.createRadialGradient(-r * 0.4, yy - r * 0.4, r * 0.2, 0, yy, r); g.addColorStop(0, rgb(mix(C.snow, [255, 255, 255], 0.7))); g.addColorStop(1, rgb(mix(C.snow, C.shade, 0.75))); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, yy, r, 0, TAU); ctx.fill(); };
      ctx.strokeStyle = rgb([104, 72, 70]); ctx.lineWidth = 0.9; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-4, -9.5); ctx.lineTo(-9, -12.6); ctx.moveTo(4, -9.5); ctx.lineTo(9, -13.6); ctx.stroke(); ball(-4.2, 5.6); ball(-12.6, 3.9); ctx.strokeStyle = rgb([214, 70, 76]); ctx.lineWidth = 1.9; ctx.beginPath(); ctx.moveTo(-3, -9.4); ctx.quadraticCurveTo(0, -8.2, 3, -9.4); ctx.moveTo(1.9, -8.8); ctx.lineTo(2.9, -5.2); ctx.stroke();
      ctx.fillStyle = rgb([44, 36, 60]); for (const d of [-1.3, 1.3]) { ctx.beginPath(); ctx.arc(d, -13.4, 0.55, 0, TAU); ctx.fill(); } ctx.fillStyle = rgb([255, 146, 60]); ctx.beginPath(); ctx.moveTo(-0.3, -12.8); ctx.lineTo(3.4, -12); ctx.lineTo(-0.2, -11.7); ctx.closePath(); ctx.fill(); ctx.fillStyle = rgb([62, 50, 84]); ctx.beginPath(); ctx.roundRect(-4, -16.6, 8, 1.3, 0.6); ctx.roundRect(-2.6, -21, 5.2, 5, 0.8); ctx.fill(); ctx.fillStyle = rgb([214, 70, 76]); ctx.fillRect(-2.6, -17.7, 5.2, 1.1); ctx.restore();
    }
    _base(ctx, C) { // turned wood with a brass band; it hides the bottom of the glass
      const wood = [122, 66, 52], dk = [44, 20, 40], g = ctx.createLinearGradient(-64, 0, 64, 0); g.addColorStop(0, rgb(mix(wood, dk, 0.35))); g.addColorStop(0.25, rgb(mix(wood, [255, 210, 170], 0.2))); g.addColorStop(0.55, rgb(wood)); g.addColorStop(1, rgb(mix(wood, dk, 0.5)));
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-52, 73); ctx.quadraticCurveTo(0, 85, 52, 73); ctx.bezierCurveTo(53, 88, 62, 92, 64, 103); ctx.quadraticCurveTo(65, 111, 58, 112.5); ctx.quadraticCurveTo(0, 122, -58, 112.5); ctx.quadraticCurveTo(-65, 111, -64, 103); ctx.bezierCurveTo(-62, 92, -53, 88, -52, 73); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = rgb(dk, 0.35); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-63.6, 104); ctx.quadraticCurveTo(0, 114.5, 63.6, 104); ctx.stroke(); ctx.strokeStyle = rgb([255, 220, 190], 0.25); ctx.beginPath(); ctx.moveTo(-63.4, 105.3); ctx.quadraticCurveTo(0, 115.8, 63.4, 105.3); ctx.stroke();
      const b = ctx.createLinearGradient(-54, 0, 54, 0); b.addColorStop(0, rgb([150, 98, 44])); b.addColorStop(0.28, rgb([255, 232, 164])); b.addColorStop(0.55, rgb([222, 170, 84])); b.addColorStop(1, rgb([128, 78, 38])); ctx.strokeStyle = b; ctx.lineWidth = 6.4; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(-53, 72.5); ctx.quadraticCurveTo(0, 84.5, 53, 72.5); ctx.stroke(); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(-52, 70.6); ctx.quadraticCurveTo(0, 82.6, 52, 70.6); ctx.stroke();
      if (this.tag) { const F = z => `600 ${z}px Georgia, "Times New Roman", serif`; ctx.font = F(10); const fz = clamp((10 * 82) / Math.max(1, ctx.measureText(this.tag).width), 6.5, 10); ctx.font = F(fz); const tw = Math.min(84, ctx.measureText(this.tag).width), pl = ctx.createLinearGradient(-46, 90, 46, 104); pl.addColorStop(0, rgb([255, 236, 180])); pl.addColorStop(0.6, rgb([240, 200, 122])); pl.addColorStop(1, rgb([222, 176, 98])); ctx.fillStyle = pl; ctx.beginPath(); ctx.roundRect(-tw / 2 - 8, 89.5, tw + 16, 14.5, 3); ctx.fill(); ctx.strokeStyle = rgb(dk, 0.4); ctx.lineWidth = 0.7; ctx.stroke(); ctx.fillStyle = rgb([62, 32, 28]); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText(this.tag, 0, 96.9 + fz * 0.33, 84); }
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, VIEW, OY };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  class SnowGlobeElement extends HTMLElement {
    static get observedAttributes() { return ['time', 'flakes', 'lights', 'tag', 'decorative']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:320px;height:320px;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;outline:none;border-radius:18px}:host([decorative]){touch-action:auto}:host(:focus-visible){box-shadow:0 0 0 2px var(--globe-focus-ring,#2F6FE4)}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas aria-hidden="true"></canvas>';
      this.canvas = this.shadowRoot.querySelector('canvas'); this.ctx = this.canvas.getContext('2d'); this.scene = new Scene({ reduced: reducedQ ? reducedQ.matches : false }); this._raf = 0; this._visible = true; this._ran = false; this._frame = this._frame.bind(this);
      this._pt = e => { const b = this.getBoundingClientRect(), S = Math.min(b.width, b.height) / VIEW || 1; return [(e.clientX - b.left - b.width / 2) / S, (e.clientY - b.top - b.height / 2) / S + OY]; };
      this._down = e => { if (e.button > 0 || e.isPrimary === false || this.hasAttribute('decorative')) return; const [x, y] = this._pt(e); if (!this.scene.hits(x, y)) return; this._p = { id: e.pointerId, x, y, cx: e.clientX, cy: e.clientY, drag: false, house: this.scene.house(x, y) }; try { this.setPointerCapture(e.pointerId); } catch (_) { /* synthetic event */ } };
      this._move = e => { const [x, y] = this._pt(e), p = this._p; if (!p) { if (e.pointerType === 'mouse') this.style.cursor = this.hasAttribute('decorative') ? '' : this.scene.house(x, y) ? 'pointer' : this.scene.hits(x, y) ? 'grab' : ''; return; } if (e.pointerId !== p.id) return; if (e.pointerType === 'mouse' && !(e.buttons & 1)) { this._up({ type: 'pointercancel', pointerId: e.pointerId }); return; } if (!p.drag) { if (Math.hypot(e.clientX - p.cx, e.clientY - p.cy) < 5) return; p.drag = true; if (this.scene.reduced) { this.shake(); return; } this.scene.grab(); this.style.cursor = 'grabbing'; } if (this.scene.held) this.scene.pull(x - p.x, y - p.y); this._wake(); };
      this._up = e => { const p = this._p; if (!p || e.pointerId !== p.id) return; this._p = null; this.style.cursor = ''; if (p.drag) this.scene.release(); else if (e.type === 'pointerup') { if (p.house) this.lights = !this.lights; else this.shake(); } this._wake(); };
      this._click = e => { if (!e.detail && !this.hasAttribute('decorative')) this.shake(); }; // assistive tech and el.click()
      this._key = e => { if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey && !this.hasAttribute('decorative')) { if (!e.repeat) this.lights = !this.lights; return; } if (e.key !== 'Enter' && e.key !== ' ' || this.hasAttribute('decorative')) return; e.preventDefault(); if (!e.repeat) this.shake(); };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this.scene.release(); this.scene.script = null; this._wake(); }; this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _fit() { const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return; const d = Math.min(window.devicePixelRatio || 1, 3), W = Math.round(w * d), H = Math.round(h * d); if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; } this._d = d; this._w = w; this._h = h; this._paint(); }
    _paint() { if (!this._w) return; this.ctx.setTransform(this._d, 0, 0, this._d, 0, 0); this.scene.draw(this.ctx, this._w, this._h); }
    _aria() {
      const d = this.hasAttribute('decorative'), S = (k, v) => { if (!this.hasAttribute(k)) { this.setAttribute(k, v); (this._mine = this._mine || {})[k] = v; } }, D = k => { if (this._mine && this._mine[k] === this.getAttribute(k)) { this.removeAttribute(k); delete this._mine[k]; } };
      if (d) { D('role'); D('tabindex'); D('aria-label'); D('aria-keyshortcuts'); this.setAttribute('aria-hidden', 'true'); } else { this.removeAttribute('aria-hidden'); S('role', 'button'); S('tabindex', '0'); S('aria-keyshortcuts', 'L'); D('aria-label'); S('aria-label', `Snow globe with a small winter village by ${this.time}, lights ${this.lights ? 'on' : 'off'}. Press to shake it, L switches the lights`); }
    }
    _evts() { return [['pointerdown', this._down], ['pointermove', this._move], ['pointerup', this._up], ['pointercancel', this._up], ['lostpointercapture', this._up], ['click', this._click], ['keydown', this._key]]; }
    connectedCallback() {
      for (const k of ['time', 'lights']) if (Object.prototype.hasOwnProperty.call(this, k)) { const v = this[k]; delete this[k]; this[k] = v; } // set before the script had loaded
      this._aria(); for (const [n, f] of this._evts()) this.addEventListener(n, f); document.addEventListener('visibilitychange', this._vis); if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => { this._fit(); this._wake(); }); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._fit(); if (!this._hello) { this._hello = true; if (!this.scene.reduced) { this.scene.hush = true; this.scene.shake(0.75, true); } } this._wake(); // it arrives with the snow already in the air
    }
    disconnectedCallback() {
      this._connected = false; this._stop(); this._p = null; this.scene.release(); for (const [n, f] of this._evts()) this.removeEventListener(n, f); document.removeEventListener('visibilitychange', this._vis); if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm); if (this._ro) { this._ro.disconnect(); this._ro = null; } if (this._io) { this._io.disconnect(); this._io = null; }
    }
    attributeChangedCallback(n, o, v) { if (o === v) return; const s = this.scene, j = !this._ran; if (n === 'time') s.setTime(v, j); else if (n === 'lights') s.setLights(v !== 'off', j); else if (n === 'flakes') s.setFlakes(parseInt(v, 10)); else if (n === 'tag') s.tag = v || ''; if (this._connected) this._aria(); if (j) this._paint(); this._wake(); }
    get time() { return this.scene.timeT ? 'day' : 'night'; } set time(v) { this.setAttribute('time', v === 'day' ? 'day' : 'night'); }
    get lights() { return !!this.scene.lightT; } set lights(v) { this.setAttribute('lights', v && v !== 'off' ? 'on' : 'off'); }
    shake(p) { this.scene.shake(p); this._wake(); } tilt(x, y) { this.scene.tilt(x, y); this._wake(); }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) { this._raf = 0; this._ran = true; if (this.scene.lazy && now - this._last < 38) { this._raf = requestAnimationFrame(this._frame); return; } const dt = Math.max(0, now - this._last) / 1000; this._last = now; const ev = this.scene.update(dt); this._paint(); for (const n of ev) this.dispatchEvent(new CustomEvent(n, { bubbles: true })); if (this.scene.busy && !this._raf && this._connected && this._visible && !document.hidden) this._raf = requestAnimationFrame(this._frame); }
  }
  SnowGlobeElement.Scene = Scene; root.SnowGlobe = SnowGlobeElement;
  if (!customElements.get('snow-globe')) customElements.define('snow-globe', SnowGlobeElement);
})(typeof window !== 'undefined' ? window : globalThis);
