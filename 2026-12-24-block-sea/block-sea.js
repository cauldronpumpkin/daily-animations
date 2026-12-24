/*!
 * <block-sea> — a cut-out cube of ocean built from blocks: swells roll through it, a paper boat rides them around a
 * lighthouse, gulls circle and fish swim behind the glass. Tap the water and rings spread out, and the boat sails there.
 * Isometric 3D on canvas 2D, no dependencies, one file.
 *
 *   <script src="block-sea.js"></script>
 *   <block-sea theme="lagoon" style="width:480px;height:360px"></block-sea>
 *
 * Attributes: theme="lagoon|dusk|midnight" (fades from one to the next; the lighthouse beam sweeps the water after dark),
 *             calm="0..1" (0 = lively swell, 1 = flat), speed="1" (0 = still, taps still ripple), decorative (ignores the pointer)
 * Properties: el.theme
 * Methods:    el.splash(x, y) — drop something in the water and call the boat over; x, y are 0..1 of the box (default: at random)
 * Events:     "splash" (detail.x, detail.y, 0..1 of the box) when someone taps the water or presses Enter or Space
 * Transparent background; fits any box shape, centred. Honours prefers-reduced-motion.
 * The scene engine (BlockSea.Scene) also runs in Node with @napi-rs/canvas, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, PI = Math.PI;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const ap = (c, t, r, dt) => c + (t - c) * (1 - Math.exp(-r * dt));
  const wrap = a => { while (a > PI) a -= TAU; while (a < -PI) a += TAU; return a; };
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const rgb = (c, a) => a == null ? `rgb(${c[0] + 0.5 | 0},${c[1] + 0.5 | 0},${c[2] + 0.5 | 0})` : `rgba(${c[0] + 0.5 | 0},${c[1] + 0.5 | 0},${c[2] + 0.5 | 0},${a})`;
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // The world is N x N blocks; one unit is one block. x runs down-right, y down-left, z up.
  const N = 14, FLOOR = -3.1, SAND = -2.45, VW = 29.4, VH = 22.6, VCY = 6.15;
  const ISLE = { x: 5, y: 5 }, LAMP = 5.35; // the lighthouse stands where four rock blocks meet
  const T = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? hex(v) : v]));
  const THEMES = {
    lagoon: T({ lo: '#1193B4', mid: '#2BBCC9', hi: '#7FE3D8', foam: '#F4FFFB', left: '#0E86A9', right: '#0A6C92', glassA: '#19A3BD', glassB: '#0B5F86', sandT: '#F6DDA8', sandS: '#E0BC7D', rockT: '#F3DDB0', rockL: '#D9B981', rockR: '#C09B66', wall: '#FFFFFF', band: '#FF6F5E', roof: '#E4523F', lamp: '#FFE9A8', boat: '#FFFFFF', flag: '#FF6F5E', fish: '#FFB347', gull: '#FFFFFF', gullS: '#5E7C8C', beam: 0.0, night: 0 }),
    dusk: T({ lo: '#8A4C9E', mid: '#D9668F', hi: '#FFA97E', foam: '#FFF0D9', left: '#7A3F94', right: '#5E2F80', glassA: '#A3559E', glassB: '#4A2570', sandT: '#F2BE94', sandS: '#CF8F7B', rockT: '#F0BC9A', rockL: '#C98985', rockR: '#A0657C', wall: '#FFF1E4', band: '#C8446C', roof: '#8E2F62', lamp: '#FFE08A', boat: '#FFF6EA', flag: '#FFD45E', fish: '#FFC07A', gull: '#FFF1E4', gullS: '#7D4C7C', beam: 0.55, night: 0.45 }),
    midnight: T({ lo: '#16275C', mid: '#23478A', hi: '#4A80BE', foam: '#D8ECFF', left: '#122050', right: '#0C163D', glassA: '#1C3775', glassB: '#0A1236', sandT: '#8087AE', sandS: '#5A6190', rockT: '#7D86B0', rockL: '#565E8C', rockR: '#40476F', wall: '#C9D3F2', band: '#5865B5', roof: '#39458E', lamp: '#FFE48F', boat: '#E9F0FF', flag: '#FFC24B', fish: '#7FB4E8', gull: '#C9D3F2', gullS: '#3C4678', beam: 1, night: 1 }),
  };
  const P = (x, y, z) => [x - y, (x + y) / 2 - z];
  const isRock = (i, j) => (i === 4 || i === 5) && (j === 4 || j === 5);

  class Scene {
    constructor(opts = {}) {
      this.reduced = !!opts.reduced; this.r = rng(opts.seed || 3); this.theme = THEMES[opts.theme] ? opts.theme : 'lagoon'; this.c = Object.assign({}, THEMES[this.theme]);
      this.calmT = this.calm = clamp(opts.calm || 0, 0, 1); this.speed = opts.speed == null ? 1 : Math.max(0, opts.speed); this.t = 20; this.rings = []; this.drops = [];
      this.h = new Float32Array(N * N); this.ptr = null; this.lift = 0; this.lx = 0; this.ly = 0; this.beamA = 0.6;
      const a = 2.2; this.b = { x: 7 + Math.cos(a) * 4.6, y: 7 + Math.sin(a) * 4.6, a: a + PI / 2, sp: this.reduced ? 0 : 0.8, z: 0, vz: 0, pitch: 0, roll: 0, goal: null, stay: 0, turn: 0 };
      this.fish = [{ u: 2.5, z: -1.1, f: 0, s: 0.55, d: 1, p: 0 }, { u: 4.2, z: -1.75, f: 0, s: 0.42, d: 1, p: 2 }, { u: 9.5, z: -1.35, f: 1, s: 0.5, d: -1, p: 4 }];
      this._heights(); this.b.z = this._zAt(this.b.x, this.b.y);
    }
    setTheme(n, jump) { if (!THEMES[n]) n = 'lagoon'; this.theme = n; if (jump) this.c = Object.assign({}, THEMES[n]); }
    setCalm(v, jump) { this.calmT = clamp(v || 0, 0, 1); if (jump) this.calm = this.calmT; }
    // box pixels to a place on the water, or null when it is not on the water
    pick(px, py, W, H, near) { const S = Math.min(W / VW, H / VH), X = (px - W / 2) / S, Y = (py - H / 2) / S + VCY, x = Y + X / 2, y = Y - X / 2; return x >= 0 && y >= 0 && x <= N && y <= N ? [x, y] : near ? [clamp(x, 0.5, N - 0.5), clamp(y, 0.5, N - 0.5)] : null; }
    setPointer(p) { this.ptr = p; }
    splash(x, y, big = 1) {
      this.rings.push({ x, y, age: 0, a: (this.reduced ? 0.4 : 1.15) * big }); if (this.rings.length > 18) this.rings.shift();
      if (!this.reduced) for (let i = 0; i < 9; i++) { const a = this.r() * TAU, s = 0.7 + this.r() * 1.3; this.drops.push({ x, y, z: this._zAt(x, y) + 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 4.4 + this.r() * 3.4, r: 0.1 + this.r() * 0.1 }); }
    }
    sailTo(x, y) { // stay on the water and off the rocks
      x = clamp(x, 2.2, N - 2.2); y = clamp(y, 2.2, N - 2.2); const dx = x - ISLE.x, dy = y - ISLE.y, d = Math.hypot(dx, dy) || 1; if (d < 3) { x = ISLE.x + (dx / d) * 3; y = ISLE.y + (dy / d) * 3; } this.b.goal = [x, y]; this.b.stay = 0; this.b.since = 0;
    }
    _wave(x, y) {
      const t = this.t, k = 1 - this.calm; let z = k * (0.42 * Math.sin(0.52 * x + 0.24 * y - 1.35 * t) + 0.27 * Math.sin(-0.33 * x + 0.61 * y - 1.02 * t + 1.1) + 0.12 * Math.sin(0.95 * x - 0.8 * y + 1.7 * t));
      const d0 = Math.hypot(x - ISLE.x, y - ISLE.y); z *= lerp(0.45, 1, smooth((d0 - 1.2) / 3)); // calmer in the lee of the rocks
      for (const r of this.rings) { const q = Math.hypot(x - r.x, y - r.y), f = q - r.age * 4.6, e = Math.exp(-r.age * 1.05) * r.a; z += e * Math.exp(-(f * f) / 3.2) * Math.cos(f * 1.75) * smooth(r.age / 0.12) - 1.0 * r.a * Math.exp(-q * q / 0.9) * Math.exp(-r.age * 5) * smooth(r.age / 0.05); }
      if (this.lift > 0.002) { const q = (x - this.lx) ** 2 + (y - this.ly) ** 2; z += 0.5 * this.lift * Math.exp(-q / 2.6); }
      return clamp(z, -1.3, 2);
    }
    _heights() { for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) this.h[i * N + j] = isRock(i, j) ? 1.02 + 0.16 * ((i + j) % 2) : this._wave(i + 0.5, j + 0.5); }
    _zAt(x, y) { const g = (i, j) => { i = clamp(i, 0, N - 1); j = clamp(j, 0, N - 1); return isRock(i, j) ? 0 : this.h[i * N + j]; }, u = x - 0.5, v = y - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j; return lerp(lerp(g(i, j), g(i + 1, j), a), lerp(g(i, j + 1), g(i + 1, j + 1), a), b); }
    update(dt) {
      dt = clamp(dt || 0, 0, 0.1); const red = this.reduced, go = red ? 0 : this.speed, W = THEMES[this.theme], c = this.c, k = 1 - Math.exp(-2.6 * dt);
      for (const n in W) c[n] = typeof W[n] === 'number' ? lerp(c[n], W[n], k) : mix(c[n], W[n], k);
      this.calm = ap(this.calm, this.calmT, 2.5, dt); this.t += dt * go; this.beamA = (this.beamA + dt * go * 0.85) % TAU;
      if (this.ptr) { if (this.lift < 0.02) { this.lx = this.ptr[0]; this.ly = this.ptr[1]; } this.lx = ap(this.lx, this.ptr[0], 12, dt); this.ly = ap(this.ly, this.ptr[1], 12, dt); } this.lift = ap(this.lift, this.ptr && !red ? 1 : 0, this.ptr ? 5 : 3, dt);
      for (const r of this.rings) r.age += dt; this.rings = this.rings.filter(r => r.age < 4.4);
      this._heights();
      let left = dt;
      while (left > 1e-6) { // the boat
        const q = Math.min(left, 1 / 120); left -= q; const b = this.b; if (red) { b.goal = null; }
        let tx, ty, want = 1.05 * go, dist = 9;
        if (b.goal) { b.since += q; tx = b.goal[0]; ty = b.goal[1]; dist = Math.hypot(tx - b.x, ty - b.y); want = 2.5 * smooth(dist / 1.6) + 0.12; if (dist < 0.7 || b.stay > 0) { b.stay += q; want = 0.1; if (b.stay > 2.2) b.goal = null; } if (b.since > 12) b.goal = null; }
        else { const a = Math.atan2(b.y - 7, b.x - 7) + 0.42, R = 4.75 + 0.35 * Math.sin(a * 3); tx = 7 + Math.cos(a) * R; ty = 7 + Math.sin(a) * R; }
        let dir = Math.atan2(ty - b.y, tx - b.x); const rx = b.x - ISLE.x, ry = b.y - ISLE.y, rd = Math.hypot(rx, ry);
        if (rd < 3.9) { const out = Math.atan2(ry, rx), side = wrap(dir - out); if (Math.abs(side) > PI / 2 - 0.15) dir = out + (side < 0 ? -1 : 1) * lerp(1.15, PI / 2, smooth((rd - 2.3) / 1.2)); } // it goes around the rocks, not over them
        const stopped = b.stay > 0 && b.goal, da = stopped ? 0 : wrap(dir - b.a); b.turn = ap(b.turn, clamp(da * 2.4, -1.9, 1.9) * (go > 0 || b.goal ? 1 : 0), 4.5, q); b.a += b.turn * q; b.sp = ap(b.sp, red ? 0 : want * (0.45 + 0.55 * Math.max(0, Math.cos(da))), 1.8, q);
        const inward = -(Math.cos(b.a) * rx + Math.sin(b.a) * ry) / (rd || 1); if (rd < 3.6 && inward > 0) b.sp *= Math.exp(-4.5 * inward * smooth((3.6 - rd) / 1.1) * q); // slow down when the bow points at the rocks
        if (red) b.sp = b.turn = 0; b.x += Math.cos(b.a) * b.sp * q; b.y += Math.sin(b.a) * b.sp * q;
        { const ex = b.x - ISLE.x, ey = b.y - ISLE.y, e = Math.hypot(ex, ey) || 1; if (e < 2.75) { const m = Math.min(2.75 - e, 2.7 * q); b.x += (ex / e) * m; b.y += (ey / e) * m; } } // and the surf always carries it clear
        const lim = v => (v < 1.7 ? v + (1.7 - v) * Math.min(1, 9 * q) : v > N - 1.7 ? v - (v - N + 1.7) * Math.min(1, 9 * q) : v); b.x = lim(b.x); b.y = lim(b.y);
        const ca = Math.cos(b.a), sa = Math.sin(b.a), z0 = this._zAt(b.x, b.y), zf = this._zAt(b.x + ca * 0.9, b.y + sa * 0.9), zb = this._zAt(b.x - ca * 0.9, b.y - sa * 0.9), zl = this._zAt(b.x - sa * 0.7, b.y + ca * 0.7), zr = this._zAt(b.x + sa * 0.7, b.y - ca * 0.7);
        b.vz += (190 * ((z0 * 2 + zf + zb) / 4 - b.z) - 17 * b.vz) * q; b.z += b.vz * q; b.pitch = ap(b.pitch, clamp(Math.atan2(zf - zb, 1.8), -0.6, 0.6), 9, q); b.roll = ap(b.roll, clamp(Math.atan2(zl - zr, 1.4) * 0.7 + b.turn * b.sp * 0.07, -0.55, 0.55), 8, q);
        for (const d of this.drops) { d.vz -= 13 * q; d.x += d.vx * q; d.y += d.vy * q; d.z += d.vz * q; }
      }
      this.drops = this.drops.filter(d => (d.x > 0 && d.y > 0) && (d.vz > 0 || d.z > (d.x < N && d.y < N ? this._zAt(d.x, d.y) : FLOOR)));
      if (!red) for (const f of this.fish) { f.face = ap(f.face == null ? f.d : f.face, f.d, 3.4, dt); f.u += f.face * (0.5 + 0.22 * Math.sin(this.t * 0.8 + f.p)) * dt * go; if (f.d > 0 && f.u > N - 1.1) f.d = -1; if (f.d < 0 && f.u < 1.1) f.d = 1; }
    }
    get busy() {
      if (!this.reduced && (this.speed > 0 || this.b.goal || this.drops.length)) return true; const W = THEMES[this.theme]; if (this.rings.length || Math.abs(this.calm - this.calmT) > 0.002 || Math.abs(this.lift - (this.ptr && !this.reduced ? 1 : 0)) > 0.004 || (this.ptr && this.lift > 0.02 && Math.abs(this.lx - this.ptr[0]) + Math.abs(this.ly - this.ptr[1]) > 0.02)) return true;
      if (Math.abs(this.b.vz) > 0.004 || this.b.sp > 0.004 && !this.reduced) return true; return Object.keys(W).some(n => typeof W[n] === 'number' ? Math.abs(W[n] - this.c[n]) > 0.004 : W[n].some((v, i) => Math.abs(v - this.c[n][i]) > 0.6));
    }
    draw(ctx, W, H) {
      ctx.clearRect(0, 0, W, H); const S = Math.min(W / VW, H / VH), c = this.c, h = this.h; ctx.save(); ctx.translate(W / 2, H / 2 - VCY * S); ctx.scale(S, S); ctx.lineJoin = 'round';
      const E = Math.max(0.012, 0.35 / S); // blocks overlap by a hair, so no background shows through the joins
      const quad = (a, b, d, e) => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(d[0], d[1]); ctx.lineTo(e[0], e[1]); ctx.closePath(); ctx.fill(); };
      const b = this.b, bd = b.x + b.y, beam = c.beam, bA = this.beamA, away = Math.cos(bA) + Math.sin(bA) < 0; // pointing away from you, the light passes behind the tower
      { // one flat shape under all the blocks, so nothing behind the canvas shows through their joins
        const pts = []; for (let j = N - 1; j >= 0; j--) pts.push(P(0, j + 1, h[j]), P(0, j, h[j])); for (let i = 0; i < N; i++) pts.push(P(i, 0, h[i * N]), P(i + 1, 0, h[i * N])); for (let j = 0; j < N; j++) pts.push(P(N, j, h[(N - 1) * N + j]), P(N, j + 1, h[(N - 1) * N + j])); for (let i = N - 1; i >= 0; i--) pts.push(P(i + 1, N, h[i * N + N - 1]), P(i, N, h[i * N + N - 1]));
        ctx.fillStyle = rgb(mix(c.lo, c.mid, 0.5)); ctx.beginPath(); pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1] + 0.02)); ctx.closePath(); ctx.fill();
      }
      const cell = (i, j) => {
        const z = h[i * N + j], rock = isRock(i, j), nb = j + 1 < N ? h[i * N + j + 1] : null, nr = i + 1 < N ? h[(i + 1) * N + j] : null;
        let top, L, R;
        if (rock) { top = c.rockT; L = c.rockL; R = c.rockR; }
        else {
          const u = (z + 0.75) / 1.6; top = u < 0.5 ? mix(c.lo, c.mid, smooth(u * 2)) : mix(c.mid, c.hi, smooth(u * 2 - 1)); const fo = smooth((z - 0.62) / 0.6); if (fo > 0) top = mix(top, c.foam, fo * 0.9);
          const near = Math.hypot(i + 0.5 - ISLE.x, j + 0.5 - ISLE.y); if (near < 2.2) top = mix(top, c.foam, 0.34 + 0.16 * Math.sin(this.t * 1.6 + i * 1.3 + j)); // surf around the rocks
          if ((i + j) % 2) top = mix(top, [255, 255, 255], 0.035); L = mix(c.left, top, 0.22); R = mix(c.right, top, 0.12);
        }
        if (beam > 0.01) { const dx = i + 0.5 - ISLE.x, dy = j + 0.5 - ISLE.y, d = Math.hypot(dx, dy); if (d > 1.2) { const o = wrap(Math.atan2(dy, dx) - bA), l = beam * 0.62 * Math.exp(-(o * o) / 0.04) * smooth((d - 2) / 5) * (1 - smooth((d - 8) / 4)); if (l > 0.01) { top = mix(top, c.lamp, l); L = mix(L, c.lamp, l * 0.4); R = mix(R, c.lamp, l * 0.4); } } }
        if (nb != null && z > nb) { ctx.fillStyle = rgb(L); quad(P(i, j + 1, z), P(i + 1 + E, j + 1, z), P(i + 1 + E, j + 1, nb - 0.05), P(i, j + 1, nb - 0.05)); }
        if (nr != null && z > nr) { ctx.fillStyle = rgb(R); quad(P(i + 1, j - E, z), P(i + 1, j + 1 + E, z), P(i + 1, j + 1 + E, nr - 0.05), P(i + 1, j - E, nr - 0.05)); }
        ctx.fillStyle = rgb(top); quad(P(i - E, j - E, z), P(i + 1 + E, j - E, z), P(i + 1 + E, j + 1 + E, z), P(i - E, j + 1 + E, z));
        if (!rock) { ctx.strokeStyle = rgb(c.foam, 0.13 + 0.22 * smooth((z - 0.1) / 0.8)); ctx.lineWidth = 0.055; ctx.beginPath(); const p = P(i, j + 1, z - 0.02), q = P(i + 1, j + 1, z - 0.02), v = P(i + 1, j, z - 0.02); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.lineTo(v[0], v[1]); ctx.stroke(); } // a lit front edge on every block
      };
      const FRONT = 2.5; // the boat goes over every block its hull covers; blocks in front that really stand higher are then drawn back over it, softly
      const boat = () => {
        this._boat(ctx); const lat = b.x - b.y;
        for (let s = Math.max(0, Math.ceil(bd + 0.2)); s + 1 <= bd + FRONT && s <= 2 * N - 2; s++) for (let i = Math.max(0, s - N + 1); i <= Math.min(N - 1, s); i++) {
          const j = s - i, z = h[i * N + j], k = smooth((s + 1 - bd - 1.15) / 0.5) * smooth((z - b.z - 0.22) / 0.35) * smooth((2.6 - Math.abs(i - j - lat)) / 0.5); if (k > 0.02) { ctx.globalAlpha = k; cell(i, j); ctx.globalAlpha = 1; }
        }
      };
      const items = [{ d: ISLE.x + ISLE.y + 1.05, f: () => { if (beam > 0.01 && away) this._beam(ctx, beam, 1); this._tower(ctx); } }, { d: bd + FRONT, f: boat }];
      for (const d of this.drops) items.push({ d: d.x + d.y + 1, f: () => { const p = P(d.x, d.y, d.z); ctx.fillStyle = rgb(c.foam); ctx.beginPath(); ctx.arc(p[0], p[1], d.r, 0, TAU); ctx.fill(); } }); items.sort((p, q) => p.d - q.d);
      for (let s = 0; s <= 2 * N - 2; s++) {
        while (items.length && s + 1 > items[0].d) items.shift().f();
        for (let i = Math.max(0, s - N + 1); i <= Math.min(N - 1, s); i++) cell(i, s - i);
      }
      const late = items.splice(0);
      this._glass(ctx, 0); this._glass(ctx, 1); late.forEach(o => o.f());
      if (beam > 0.01) this._beam(ctx, beam, away ? 2 : 3);
      this._gulls(ctx); ctx.restore();
    }
    _glass(ctx, right) { // the two cut faces: water, sand and a few fish, drawn in the face's own slanted plane (u along, z up)
      const c = this.c, h = this.h, o = right ? P(N, N, 0) : P(0, N, 0); ctx.save(); ctx.transform(1, right ? -0.5 : 0.5, 0, -1, o[0], o[1]);
      const zt = u => right ? h[(N - 1) * N + (N - 1 - u)] : h[u * N + N - 1];
      const path = (dz) => { ctx.beginPath(); ctx.moveTo(0, FLOOR + (dz ? 0.12 : 0)); for (let u = 0; u < N; u++) { ctx.lineTo(u, zt(u) + dz); ctx.lineTo(u + 1, zt(u) + dz); } ctx.lineTo(N, FLOOR + (dz ? 0.12 : 0)); ctx.closePath(); };
      const g = ctx.createLinearGradient(0, 1.2, 0, FLOOR), k = right ? 0.2 : 0, dk = [8, 14, 50]; g.addColorStop(0, rgb(mix(mix(c.glassA, c.hi, 0.18), dk, k))); g.addColorStop(0.35, rgb(mix(c.glassA, dk, k))); g.addColorStop(1, rgb(mix(c.glassB, dk, k))); ctx.fillStyle = g; path(0.01); ctx.fill();
      ctx.save(); path(0); ctx.clip();
      const n = c.night, t = this.t; for (let i = 0; i < 5; i++) { const x = (i * 3.1 + 1 + Math.sin(t * 0.22 + i) * 0.7) % N; ctx.fillStyle = rgb(c.foam, 0.055 * (1 - 0.5 * n)); ctx.beginPath(); ctx.moveTo(x, 2); ctx.lineTo(x + 0.9, 2); ctx.lineTo(x - 0.4, FLOOR); ctx.lineTo(x - 1.9, FLOOR); ctx.closePath(); ctx.fill(); } // light shafts
      for (const f of this.fish) if (f.f === right) {
        const fx = f.face == null ? f.d : f.face, wag = Math.sin(t * 7 + f.p) * 0.16; ctx.save(); ctx.translate(f.u, f.z + Math.sin(t * 1.1 + f.p) * 0.12); ctx.scale(f.s * (Math.abs(fx) < 0.08 ? 0.08 : fx), f.s); ctx.fillStyle = rgb(mix(c.fish, c.glassB, 0.18)); ctx.beginPath(); ctx.moveTo(1, 0); ctx.bezierCurveTo(0.6, 0.55, -0.3, 0.55, -0.75, 0.05); ctx.lineTo(-1.3, 0.45 + wag); ctx.lineTo(-1.15, wag * 0.6); ctx.lineTo(-1.3, -0.45 + wag); ctx.lineTo(-0.75, -0.05); ctx.bezierCurveTo(-0.3, -0.55, 0.6, -0.55, 1, 0); ctx.fill();
        ctx.fillStyle = rgb(c.glassB); ctx.beginPath(); ctx.arc(0.55, 0.12, 0.1, 0, TAU); ctx.fill(); ctx.restore();
      }
      ctx.fillStyle = rgb(mix(c.sandS, dk, k * 0.8)); ctx.beginPath(); ctx.moveTo(0, FLOOR); for (let u = 0; u <= N; u += 0.5) ctx.lineTo(u, SAND + 0.16 * Math.sin((right ? N + u : u) * 0.9)); ctx.lineTo(N, FLOOR); ctx.closePath(); ctx.fill();
      ctx.restore(); ctx.strokeStyle = rgb(c.foam, 0.55); ctx.lineWidth = 0.07; ctx.beginPath(); for (let u = 0; u < N; u++) { ctx[u ? 'lineTo' : 'moveTo'](u, zt(u) - 0.02); ctx.lineTo(u + 1, zt(u) - 0.02); } ctx.stroke(); ctx.restore();
    }
    _tower(ctx) {
      const c = this.c, o = P(ISLE.x, ISLE.y, 1.1), X = o[0], Y = o[1], n = c.night, dk = [30, 20, 70];
      const ring = (z0, r0, z1, r1, col) => { // a slice of a cone, lit from the left
        const g = ctx.createLinearGradient(X - r0, 0, X + r0, 0); g.addColorStop(0, rgb(mix(col, dk, 0.04))); g.addColorStop(0.3, rgb(mix(col, [255, 255, 255], 0.14))); g.addColorStop(1, rgb(mix(col, dk, 0.32))); ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(X - r1, Y - z1); ctx.ellipse(X, Y - z1, r1, r1 / 2, 0, PI, 0, false); ctx.lineTo(X + r0, Y - z0); ctx.ellipse(X, Y - z0, r0, r0 / 2, 0, 0, PI, false); ctx.closePath(); ctx.fill(); };
      ctx.fillStyle = 'rgba(40,20,70,0.16)'; ctx.beginPath(); ctx.ellipse(X + 0.35, Y + 0.1, 1.15, 0.55, 0, 0, TAU); ctx.fill();
      const zs = [0, 0.85, 1.6, 2.35, 3.05], rr = z => lerp(0.92, 0.6, z / 3.05); for (let i = 0; i < 4; i++) ring(zs[i], rr(zs[i]), zs[i + 1] + 0.01, rr(zs[i + 1]), i % 2 ? c.band : c.wall);
      ctx.fillStyle = rgb(mix(mix(c.wall, dk, 0.72), c.lamp, n * 0.95)); ctx.beginPath(); ctx.ellipse(X - 0.12, Y - 1.05 - 0.9, 0.15, 0.24, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = rgb(mix(c.roof, dk, 0.25)); ctx.beginPath(); ctx.moveTo(X - 0.2, Y + 0.45); ctx.lineTo(X - 0.2, Y - 0.05); ctx.ellipse(X, Y - 0.05, 0.2, 0.22, 0, PI, 0); ctx.lineTo(X + 0.2, Y + 0.45); ctx.closePath(); ctx.fill();
      ring(3.02, 0.86, 3.2, 0.86, c.roof); ctx.fillStyle = rgb(mix(c.roof, [255, 255, 255], 0.2)); ctx.beginPath(); ctx.ellipse(X, Y - 3.2, 0.86, 0.43, 0, 0, TAU); ctx.fill();
      ring(3.2, 0.5, 3.95, 0.5, mix(mix(c.lamp, [170, 220, 235], 0.55 * (1 - n)), [255, 255, 255], 0.15)); ctx.strokeStyle = rgb(c.roof); ctx.lineWidth = 0.09; for (const u of [-0.3, 0.05, 0.36]) { ctx.beginPath(); ctx.moveTo(X + u, Y - 3.2 + 0.2); ctx.lineTo(X + u, Y - 3.95 + 0.2); ctx.stroke(); }
      const g = ctx.createLinearGradient(X - 0.7, 0, X + 0.7, 0); g.addColorStop(0, rgb(c.roof)); g.addColorStop(0.3, rgb(mix(c.roof, [255, 255, 255], 0.18))); g.addColorStop(1, rgb(mix(c.roof, dk, 0.35))); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(X, Y - 4.75); ctx.lineTo(X + 0.7, Y - 3.95); ctx.ellipse(X, Y - 3.95, 0.7, 0.35, 0, 0, PI, false); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.arc(X, Y - 4.78, 0.12, 0, TAU); ctx.fill();
    }
    _beam(ctx, k, part) { // a soft fan of light from the lamp down to the water, sweeping round (1 = the fan, 2 = the glow at the lamp)
      const c = this.c, a = this.beamA, z = 1.1 + 3.55, o = P(ISLE.x, ISLE.y, z), L = 9.5, ze = 0.2; ctx.save(); if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'lighter';
      if (part & 1) for (const [w, al] of [[0.17, 0.2], [0.09, 0.24]]) { const p = P(ISLE.x + Math.cos(a - w) * L, ISLE.y + Math.sin(a - w) * L, ze), q = P(ISLE.x + Math.cos(a + w) * L, ISLE.y + Math.sin(a + w) * L, ze), g = ctx.createRadialGradient(o[0], o[1], 0, o[0], o[1], Math.min(Math.hypot(p[0] - o[0], p[1] - o[1]), Math.hypot(q[0] - o[0], q[1] - o[1]))); g.addColorStop(0, rgb(c.lamp, al * 1.7 * k)); g.addColorStop(0.35, rgb(c.lamp, al * k * 0.8)); g.addColorStop(1, rgb(c.lamp, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.closePath(); ctx.fill(); }
      if (part & 2) { const g = ctx.createRadialGradient(o[0], o[1], 0, o[0], o[1], 2.3); g.addColorStop(0, rgb(c.lamp, 0.75 * k)); g.addColorStop(0.3, rgb(c.lamp, 0.25 * k)); g.addColorStop(1, rgb(c.lamp, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(o[0], o[1], 2.3, 0, TAU); ctx.fill(); } ctx.restore();
    }
    _boat(ctx) { // a folded paper boat: real 3D points, turned, pitched and rolled with the water
      const b = this.b, c = this.c, ca = Math.cos(b.a), sa = Math.sin(b.a), cp = Math.cos(b.pitch), sp = Math.sin(b.pitch), cr = Math.cos(b.roll), sr = Math.sin(b.roll), K = 1.32;
      const V = (f, s, u) => { f *= K; s *= K; u *= K; const s1 = s * cr - u * sr, u1 = s * sr + u * cr, f1 = f * cp - u1 * sp, u2 = f * sp + u1 * cp; return [b.x + f1 * ca - s1 * sa, b.y + f1 * sa + s1 * ca, b.z - 0.02 + u2]; };
      const pt = v => P(v[0], v[1], v[2]), light = [-0.35, 0.45, 0.82], cam = [0.577, 0.577, 0.577], dk = mix(c.boat, mix(c.right, c.band, 0.25), 0.5);
      const face = (vs, col) => { const [p, q, r] = vs, a = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], d = [r[0] - p[0], r[1] - p[1], r[2] - p[2]]; let n = [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]]; const l = Math.hypot(...n) || 1; n = n.map(x => x / l); if (n[0] * cam[0] + n[1] * cam[1] + n[2] * cam[2] < 0) n = n.map(x => -x);
        const lit = clamp(0.6 + 0.52 * (n[0] * light[0] + n[1] * light[1] + n[2] * light[2]), 0, 1); ctx.fillStyle = ctx.strokeStyle = rgb(mix(col ? mix(col, [40, 20, 70], 0.35) : dk, col || c.boat, lit)); ctx.lineWidth = 0.05; ctx.beginPath(); vs.forEach((v, i) => { const s = pt(v); ctx[i ? 'lineTo' : 'moveTo'](s[0], s[1]); }); ctx.closePath(); ctx.fill(); ctx.stroke(); };
      const sh = P(b.x, b.y, b.z - 0.04); ctx.save(); ctx.translate(sh[0], sh[1]); ctx.scale(1, 0.5); ctx.rotate(PI / 4 + b.a); // its shade and the foam at the waterline
      ctx.fillStyle = rgb(c.right, 0.35); ctx.beginPath(); ctx.ellipse(0, 0, 1.85, 1.0, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = rgb(c.foam, 0.55 * clamp(b.sp / 1.2, 0.2, 1)); ctx.lineWidth = 0.13; ctx.beginPath(); ctx.ellipse(-0.15, 0, 1.75, 0.95, 0, 0.35, TAU - 0.35); ctx.stroke(); ctx.restore();
      const bow = V(1.12, 0, 0.72), st = V(-1.12, 0, 0.72), kf = V(0.62, 0, 0), kb = V(-0.62, 0, 0), side = s => [V(0, 0.5 * s, 0.42), V(0.55, 0.2 * s, 0), V(-0.55, 0.2 * s, 0)];
      const mid = s => V(0, 0.5 * s, 0.42), f = s => V(0.55, 0.2 * s, 0), k = s => V(-0.55, 0.2 * s, 0), shade = mix(dk, c.right, 0.25), hull = [];
      for (const s of [-1, 1]) hull.push([bow, mid(s), f(s), kf], [st, mid(s), k(s), kb], [mid(s), f(s), k(s)]);
      const cen = V(0, 0, 0.3), out = hull.map(vs => { // each side of the hull on its own: does it face you or turn away?
        const [p, q, r] = vs, a = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], d = [r[0] - p[0], r[1] - p[1], r[2] - p[2]]; let n = [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]]; if (n[0] * (p[0] - cen[0]) + n[1] * (p[1] - cen[1]) + n[2] * (p[2] - cen[2]) < 0) n = n.map(x => -x); return n[0] * cam[0] + n[1] * cam[1] + n[2] * cam[2]; });
      hull.forEach((vs, i) => { if (out[i] <= 0) face(vs, shade); }); face([bow, mid(1), st, mid(-1)], shade);
      const top = V(0, 0, 1.42), sf = V(0.56, 0, 0.36), sb = V(-0.56, 0, 0.36), lean = (ca - sa) * 0.5 + 0.5; // the sail's two sides blend their shading as it turns edge on
      for (const s of (ca - sa > 0 ? [-1, 1] : [1, -1])) face([top, sf, V(0, 0.16 * s, 0.3), sb], null, smooth(lean));
      const p0 = pt(V(0, 0, 1.4)), p1 = pt(V(0, 0, 1.95)); ctx.strokeStyle = rgb(mix(c.flag, [40, 20, 70], 0.3)); ctx.lineWidth = 0.08; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
      const fl = Math.sin(this.t * 6) * 0.07, a = pt(V(-0.02, 0, 1.95)), d = pt(V(-0.62, fl, 1.78 + fl * 0.5)), e = pt(V(-0.02, 0, 1.58)); ctx.fillStyle = rgb(c.flag); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(d[0], d[1]); ctx.lineTo(e[0], e[1]); ctx.closePath(); ctx.fill();
      hull.forEach((vs, i) => { if (out[i] > 0) face(vs); });
    }
    _gulls(ctx) {
      const c = this.c, t = this.t; for (let i = 0; i < 2; i++) {
        const w = 0.34 - i * 0.07, a = t * w * (i ? -1 : 1) + i * 2.4, R = 3.1 + i * 1.1, p = P(ISLE.x + Math.cos(a) * R, ISLE.y + Math.sin(a) * R, 5.1 + i * 0.7 + Math.sin(t * 0.7 + i) * 0.3), dir = (-Math.sin(a) - Math.cos(a)) * (i ? -1 : 1), gl = smooth(Math.sin(t * 0.6 + i * 2) * 2 + 0.4), f = Math.sin(t * 8.5 + i) * 0.42 * gl + 0.12 * (1 - gl), s = 0.8 - i * 0.12;
        ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(clamp(dir * 0.12, -0.2, 0.2)); ctx.scale(s, s); ctx.strokeStyle = rgb(mix(c.gullS, c.gull, 0.1)); ctx.lineWidth = 0.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(-1.05, -f * 1.2 + 0.05); ctx.quadraticCurveTo(-0.5, -0.36 - f * 0.7, 0, 0.05); ctx.quadraticCurveTo(0.5, -0.36 - f * 0.7, 1.05, -f * 1.2 + 0.05); ctx.stroke(); ctx.restore();
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, THEMES, N };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  class BlockSeaElement extends HTMLElement {
    static get observedAttributes() { return ['theme', 'calm', 'speed', 'decorative']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:420px;height:320px;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;outline:none;border-radius:18px}:host(:focus-visible){box-shadow:0 0 0 2px var(--block-sea-focus-ring,#2F7FD1)}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas aria-hidden="true"></canvas>';
      this.canvas = this.shadowRoot.querySelector('canvas'); this.ctx = this.canvas.getContext('2d');
      this.scene = new Scene({ theme: this.getAttribute('theme'), calm: this._num('calm', 0), speed: this._num('speed', 1), reduced: reducedQ ? reducedQ.matches : false });
      this._raf = 0; this._visible = true; this._ran = false; this._frame = this._frame.bind(this);
      this._at = e => { const b = this.getBoundingClientRect(); return this.scene.pick(e.clientX - b.left, e.clientY - b.top, b.width, b.height); };
      this._move = e => { if (this.hasAttribute('decorative')) return; const p = this._at(e); this.canvas.style.cursor = p ? 'pointer' : ''; this.scene.setPointer(e.pointerType === 'mouse' ? p : null); this._wake(); };
      this._key = e => { if (e.key !== 'Enter' && e.key !== ' ' || this.hasAttribute('decorative')) return; e.preventDefault(); if (e.repeat) return; const p = [2 + Math.random() * (N - 4), 2 + Math.random() * (N - 4)], w = this._w || 1, h = this._h || 1, S = Math.min(w / VW, h / VH), q = P(p[0], p[1], 0); this._drop(p); this._say(0.5 + (q[0] * S) / w, 0.5 + ((q[1] - VCY) * S) / h); };
      this._leave = () => { this.scene.setPointer(null); this._wake(); };
      this._click = e => { if (this.hasAttribute('decorative')) return; const p = this._at(e); if (!p) return; const b = this.getBoundingClientRect(); this._drop(p); this._say((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height); };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _num(n, d) { const v = parseFloat(this.getAttribute(n)); return isNaN(v) ? d : v; }
    _say(x, y) { this.dispatchEvent(new CustomEvent('splash', { detail: { x, y }, bubbles: true })); }
    _drop(p) { this.scene.splash(p[0], p[1]); this.scene.sailTo(p[0], p[1]); this._wake(); }
    _fit() {
      const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return; const dpr = Math.min(window.devicePixelRatio || 1, 3), W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; } this._dpr = dpr; this._w = w; this._h = h; this._paint();
    }
    _paint() { if (!this._w) return; this.ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0); this.scene.draw(this.ctx, this._w, this._h); }
    connectedCallback() {
      if (Object.prototype.hasOwnProperty.call(this, 'theme')) { const v = this.theme; delete this.theme; this.theme = v; } // set before the script had loaded
      this._aria();
      for (const [n, f] of this._evts()) this.addEventListener(n, f);
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => { this._fit(); this._wake(); }); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._fit(); this._wake();
    }
    _aria() { // something to press, or a plain decoration
      const d = this.hasAttribute('decorative'), own = (k, v) => { if (!this.hasAttribute(k)) this.setAttribute(k, v); };
      if (d) { this.setAttribute('aria-hidden', 'true'); this.removeAttribute('role'); this.removeAttribute('tabindex'); } else { this.removeAttribute('aria-hidden'); own('role', 'button'); own('tabindex', '0'); own('aria-label', 'A paper boat sailing around a lighthouse. Press to make a splash'); }
    }
    _evts() { return [['pointermove', this._move], ['pointerleave', this._leave], ['pointercancel', this._leave], ['click', this._click], ['keydown', this._key]]; }
    disconnectedCallback() {
      this._connected = false; this._stop(); for (const [n, f] of this._evts()) this.removeEventListener(n, f);
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis); if (this._ro) { this._ro.disconnect(); this._ro = null; } if (this._io) { this._io.disconnect(); this._io = null; } this.scene.setPointer(null);
    }
    attributeChangedCallback(n, o, v) {
      if (o === v) return; if (n === 'theme') this.scene.setTheme(v, !this._ran); if (n === 'calm') this.scene.setCalm(this._num('calm', 0), !this._ran); if (n === 'speed') this.scene.speed = Math.max(0, this._num('speed', 1)); if (n === 'decorative') { this.scene.setPointer(null); this.canvas.style.cursor = ''; if (this._connected) this._aria(); }
      if (!this._ran) this._paint(); this._wake();
    }
    get theme() { return this.scene.theme; }
    set theme(v) { this.setAttribute('theme', v); }
    splash(x, y) { let p = null; if (x != null && y != null) p = this.scene.pick(x * (this._w || 1), y * (this._h || 1), this._w || 1, this._h || 1, true); else p = [2 + Math.random() * (N - 4), 2 + Math.random() * (N - 4)]; if (p) this._drop(p); }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) { this._raf = 0; this._ran = true; const dt = (now - this._last) / 1000; this._last = now; this.scene.update(dt); this._paint(); if (!this.scene.busy) return; this._raf = requestAnimationFrame(this._frame); }
  }
  BlockSeaElement.Scene = Scene;
  root.BlockSea = BlockSeaElement;
  if (!customElements.get('block-sea')) customElements.define('block-sea', BlockSeaElement);
})(typeof window !== 'undefined' ? window : globalThis);
