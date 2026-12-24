/*!
 * <kaleido-glass> — a kaleidoscope you can turn. Pieces of coloured glass float and tumble in a slowly turning cell,
 * and two mirrors fold them into a pattern that never comes back the same.
 * One canvas: a small physics cell, painted once and mirrored round. No dependencies, one file.
 *
 *   <script src="kaleido-glass.js"></script>
 *   <kaleido-glass style="width:320px;height:320px"></kaleido-glass>
 *
 * Attributes: folds="6" (3 to 12 arms), palette="jewel | sea | citrus | orchid", colors="#E23D5B,#2F6BE0,…" (your own, wins over palette),
 *             turn="1" (speed, negative turns the other way, 0 = stands still), backdrop="#FFF9EE" (the light behind the glass),
 *             seed (a number, for the same arrangement every time; otherwise every one starts differently), decorative
 * Properties: el.palette, el.folds
 * Methods:    el.knock(strength = 1) (a tap on the tube), el.spin(turns) (up to 4 at a time)
 * Events:     "knock"
 * CSS:        --kaleido-focus-ring
 * Touch:      drag around to turn it, let go with a flick to keep it spinning, tap to make the glass jump. Arrow keys and Enter do the same.
 * Rests when nothing moves, pauses off screen, honours prefers-reduced-motion (it only moves while you turn it).
 * The scene engine (KaleidoGlass.Scene) also runs in Node, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, PI = Math.PI;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const rgb = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
  const WHITE = [255, 255, 255], INK = [34, 20, 58], LIGHT = [255, 249, 238];
  let probe = null;
  function parse(c, d) { // any CSS colour in the browser, hex or rgb() in Node
    if (!c) return d; let s = String(c).trim(), m;
    if (typeof document !== 'undefined' && !/^#|^rgb/i.test(s)) { probe = probe || document.createElement('canvas').getContext('2d'); if (probe) { probe.fillStyle = '#010203'; probe.fillStyle = s; if (probe.fillStyle !== '#010203') s = probe.fillStyle; } }
    if ((m = /^#([0-9a-f]{3,8})$/i.exec(s))) { let h = m[1]; if (h.length < 6) h = [...h].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
    if ((m = /^rgba?\(([^)]+)\)/i.exec(s))) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); if (v.length >= 3 && v.every(isFinite)) return v.slice(0, 3); }
    return d;
  }
  const splitColors = s => String(s).match(/[a-z-]+\([^)]*\)|[^,\s][^,]*/gi) || [];
  const PALETTES = {
    jewel: ['#E5304F', '#2A63E8', '#12A874', '#FFB11F', '#8B3FE0', '#FF6FA8', '#19B5D8'], sea: ['#0E6FB8', '#16B3B0', '#7FD6E8', '#2E4FD0', '#F5B65A', '#4FD0A0', '#F27D72'],
    citrus: ['#FF7A1A', '#FFC928', '#E8384F', '#8CC63E', '#FF9FA8', '#F25C2B', '#2FA58C'], orchid: ['#C43BD8', '#6B4BF0', '#FF6FB4', '#3F8CFF', '#FFB38A', '#9E1F7A', '#7FE0D8'],
  };
  for (const k in PALETTES) PALETTES[k] = PALETTES[k].map(c => parse(c));
  // the cell is a drum of radius 62; the mirrors look at the slice below AY, down to the wall; on screen that slice is OUT long
  const CELL = 62, AY = -9, OUT = 100, VIEW = 216;

  class Scene {
    constructor(o = {}) {
      this.reduced = !!o.reduced; this.seed = o.seed || 11; this.folds = clamp(Math.round(o.folds) || 6, 3, 12); this.turn = o.turn == null ? 1 : o.turn; this.light = parse(o.backdrop, LIGHT); this.t = 0; this.w = 0.24 * this.turn; this.th = 0; this.held = false; this.want = 0; this.flash = 9; this.pop = 0; this.popV = 0; this.push = 0;
      this.cols = PALETTES.jewel; if (o.palette) this.setPalette(o.palette); if (o.colors) this.setColors(o.colors); this.p = []; this._fill(); this.mass = this.p.reduce((a, p) => a + p.r * p.r, 0); const r = this.reduced; this.reduced = false; const w = this.w; this.w = 0.6; for (let i = 0; i < 420; i++) this._step(1 / 60, true); this.w = r ? 0 : w; this.reduced = r; if (r) this._rest();
    }
    _rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
    setPalette(n) { this.cols = PALETTES[n] || PALETTES.jewel; this._recolor(); } setColors(c) { const v = (Array.isArray(c) ? c : splitColors(c)).map(x => (Array.isArray(x) ? x : parse(x, null))).filter(Boolean); if (v.length) { this.cols = v; this._recolor(); } }
    _recolor() { (this.p || []).forEach((p, i) => { p.to = this.cols[p.ci % this.cols.length]; p.wait = 0.02 * i; }); }
    _fill() { // two layers that slide over each other: big cut glass behind, small beads and slivers in front
      const add = (layer, r, kind) => { const n = kind === 'gem' ? 5 + Math.floor(this._rnd() * 4) : kind === 'shard' ? 3 + Math.floor(this._rnd() * 2) : 0, pts = []; for (let i = 0; i < n; i++) { const a = ((i + (this._rnd() - 0.5) * 0.5) / n) * TAU, q = r * lerp(0.92, 1.16, this._rnd()) * (kind === 'shard' && i % 2 ? 0.72 : 1); pts.push([Math.cos(a) * q, Math.sin(a) * q]); }
        const ci = this.p.length, a = this._rnd() * TAU, d = Math.sqrt(this._rnd()) * (CELL - r); this.p.push({ layer, r, kind, pts, tx: (this._rnd() - 0.5) * r * 0.35, ty: (this._rnd() - 0.5) * r * 0.35, ci, to: this.cols[ci % this.cols.length], c: this.cols[ci % this.cols.length], wait: 0, x: Math.cos(a) * d, y: Math.sin(a) * d, vx: 0, vy: 0, a: this._rnd() * TAU, av: 0, st: lerp(0.4, 1, this._rnd()) }); };
      for (let i = 0; i < 20; i++) add(0, lerp(9, 15.5, this._rnd()), i % 4 === 3 ? 'petal' : 'gem'); for (let i = 0; i < 48; i++) add(1, lerp(2.4, 7.2, Math.pow(this._rnd(), 1.3)), i % 3 === 0 ? 'bead' : i % 3 === 1 ? 'shard' : i % 2 ? 'gem' : 'ring');
    }
    grab() { this.held = true; this.want = 0; } drag(da, dt) { this.want += da; if (dt > 0) this.w = lerp(this.w, clamp(da / dt, -4.5, 4.5), 0.45); } release(still) { this.held = false; this.push = 0; if (still) this.w = 0; }
    spin(turns) { this.push = clamp(this.push + turns * TAU, -TAU * 4, TAU * 4); }
    _rest() { for (let i = 0; i < 330 && !(this.calm > 5.1); i++) { this.flash = 9; this._step(1 / 60, true); } } // straight to where everything lies still
    knock(k = 1) { k = clamp(+k || 1, 0.1, 2); if (this.reduced) { this._jump(k); this.calm = 0; this._rest(); return; } this.flash = 0; this._jump(k); this.popV -= 3.2 * k; }
    _jump(k) { for (const p of this.p) { p.vx += (this._rnd() - 0.5) * 150 * k; p.vy -= (60 + 110 * this._rnd()) * k * (0.6 + 0.4 * p.st); p.av += (this._rnd() - 0.5) * 9 * k; } }
    get busy() { return this.held || this.turn !== 0 && !this.reduced || Math.abs(this.w) > 0.002 || Math.abs(this.push) > 0.002 || Math.abs(this.want) > 1e-4 || this.flash < 0.9 || Math.abs(this.pop) + Math.abs(this.popV) > 0.004 || this.calm < 5.1 || this.p.some(p => p.c !== p.to); }
    update(dt) { dt = clamp(dt || 0, 0, 0.1); let left = dt; while (left > 1e-6) { const q = Math.min(left, 1 / 90); left -= q; this._step(q); } }
    _step(q, free) {
      this.t += q; this.flash += q; const red = this.reduced && !free, ap = (c, t, r) => c + (t - c) * (1 - Math.exp(-r * q)); let w;
      if (this.held) { const s = this.want * (1 - Math.exp(-30 * q)); this.want -= s; w = clamp(s / q, -14, 14); } // follow the hand
      else { this.want = 0; if (!free) this.w = ap(this.w, red ? 0 : 0.24 * this.turn, red ? 9 : 1.1); w = this.w; if (Math.abs(this.push) > 0.002) { const s = this.push * (1 - Math.exp(-3.2 * q)); this.push -= s; w += s / q; } else this.push = 0; }
      this.th += w * q; this.popV += (-260 * this.pop - 15 * this.popV) * q; this.pop += this.popV * q; const P = this.p, G = 68; let mv = 0;
      // when nothing turns, the oil slowly thickens until the glass lies still, and then it is left alone
      this.calm = Math.abs(w) > 0.004 || this.flash < 1.2 ? 0 : (this.calm || 0) + q; const asleep = this.calm > 5, thick = Math.exp(-Math.max(0, this.calm - 0.8) * 5 * q), nudge = asleep ? 0 : smooth(1 - (this.calm - 3) / 2);
      if (asleep) for (const p of P) p.vx = p.vy = p.av = 0;
      this.oil = ap(this.oil || 1.5, this.held ? 5 : 1.5, this.held ? 12 : 2.5); // in the hand the glass comes along at once
      for (const p of P) {
        const drag = 1 - Math.exp(-this.oil * q); p.vx += (-p.y * w * 0.8 - p.vx) * drag; p.vy += (p.x * w * 0.8 - p.vy) * drag + G * q * nudge; p.vx *= thick; p.vy *= thick; p.av *= thick; p.x += p.vx * q; p.y += p.vy * q; p.a += p.av * q; p.av += (w - p.av) * (1 - Math.exp(-1.2 * q)); // thick oil turns with the cell and carries the glass
        if (p.c !== p.to) { if (p.wait > 0) p.wait -= q; else { const c = mix(p.c, p.to, 1 - Math.exp(-6 * q)); p.c = Math.abs(c[0] - p.to[0]) + Math.abs(c[1] - p.to[1]) + Math.abs(c[2] - p.to[2]) < 1.5 ? p.to : c; } }
      }
      for (let it = 0; it < (asleep ? 0 : 3); it++) {
        for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { const a = P[i], b = P[j]; if (a.layer !== b.layer) break; const dx = b.x - a.x, dy = b.y - a.y, m = (a.r + b.r) * 0.94, d2 = dx * dx + dy * dy; if (d2 >= m * m || d2 < 1e-6) continue; const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, o = (m - d) * 0.42 * nudge, ma = a.r * a.r, mb = b.r * b.r, k = mb / (ma + mb); a.x -= nx * o * k; a.y -= ny * o * k; b.x += nx * o * (1 - k); b.y += ny * o * (1 - k); const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; if (vn < 0) { const J = -vn * 1.1; a.vx -= nx * J * k; a.vy -= ny * J * k; b.vx += nx * J * (1 - k); b.vy += ny * J * (1 - k); } const vt = (b.vx - a.vx) * -ny + (b.vy - a.vy) * nx, f = vt * 0.06; a.vx -= ny * f * k; a.vy += nx * f * k; b.vx += ny * f * (1 - k); b.vy -= nx * f * (1 - k); a.av += (vt / a.r) * 0.012; b.av += (vt / b.r) * 0.012; }
        for (const p of P) { const d = Math.hypot(p.x, p.y), m = CELL - p.r * 0.94; if (d <= m) continue; const nx = p.x / d, ny = p.y / d; p.x = nx * m; p.y = ny * m; const vn = p.vx * nx + p.vy * ny; if (vn > 0) { p.vx -= vn * 1.15 * nx; p.vy -= vn * 1.15 * ny; } const vt = -p.vx * ny + p.vy * nx, s = (w * CELL - vt) * 0.035; p.vx -= ny * s; p.vy += nx * s; p.av = lerp(p.av, w + (vt - w * CELL) / p.r * -0.12, 0.05); } // the wall takes the glass along until it slides back
      }
      for (const p of P) { const v = Math.hypot(p.vx, p.vy); if (v > 260) { p.vx *= 260 / v; p.vy *= 260 / v; } mv = Math.max(mv, v); } this.move = mv; let cx = 0, cy = 0; for (const p of P) { const m = p.r * p.r; cx += p.x * m; cy += p.y * m; } const r0 = Math.atan2(cx, cy); if (this.lean == null) this.lean = r0; else { const d = r0 - this.lean, k = Math.min(1, Math.hypot(cx, cy) / this.mass / 18); this.lean += clamp(Math.atan2(Math.sin(d), Math.cos(d)) * 2.4 * k, -1.8, 1.8) * q; } // the mirrors keep facing the heap, so the picture stays full
      this.wash = this.wash || []; for (let i = 0; i < 7; i++) { const c = this.cols[(i * 2 + 1) % this.cols.length]; this.wash[i] = this.wash[i] ? mix(this.wash[i], c, 1 - Math.exp(-3 * q)) : c; }
    }
    // ---- drawing ----
    _piece(ctx, p) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); const c = p.c, r = p.r, line = Math.max(0.35, r * 0.045), back = p.layer === 0, al = back ? 0.86 : 0.95, shade = (a, k) => { const v = Math.cos(a + p.a + 2.2) * k; return v > 0 ? mix(c, WHITE, v) : mix(c, INK, -v * 0.6); }; ctx.lineJoin = 'round';
      if (p.pts.length) { // cut glass: every facet catches the light in its own way as the piece turns
        const N = p.pts.length, T = p.pts.map(q => [q[0] * 0.52 + p.tx, q[1] * 0.52 + p.ty]);
        for (let i = 0; i < N; i++) { const a = p.pts[i], b = p.pts[(i + 1) % N], u = T[i], v = T[(i + 1) % N], m = Math.atan2(a[1] + b[1], a[0] + b[0]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(v[0], v[1]); ctx.lineTo(u[0], u[1]); ctx.closePath(); ctx.fillStyle = ctx.strokeStyle = rgb(shade(m, 0.46), al); ctx.fill(); }
        ctx.beginPath(); T.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.fillStyle = rgb(mix(c, WHITE, 0.3), al); ctx.fill(); ctx.strokeStyle = rgb(mix(c, WHITE, 0.72), 0.75); ctx.lineWidth = line; ctx.stroke(); ctx.beginPath(); p.pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath();
      } else if (p.kind === 'petal') { const g = ctx.createLinearGradient(-r, 0, r, 0); g.addColorStop(0, rgb(shade(PI, 0.5), al)); g.addColorStop(1, rgb(shade(0, 0.5), al)); ctx.beginPath(); ctx.moveTo(-r * 1.1, 0); ctx.quadraticCurveTo(0, -r * 1.25, r * 1.1, 0); ctx.quadraticCurveTo(0, r * 1.25, -r * 1.1, 0); ctx.closePath(); ctx.fillStyle = g; ctx.fill(); ctx.save(); ctx.strokeStyle = rgb(mix(c, WHITE, 0.7), 0.8); ctx.lineWidth = line; for (const k of [0.62, 0.28]) { ctx.beginPath(); ctx.moveTo(-r * 1.1 * k - r * 0.1, 0); ctx.quadraticCurveTo(0, -r * 1.25 * k, r * 1.1 * k + r * 0.1, 0); ctx.quadraticCurveTo(0, r * 1.25 * k, -r * 1.1 * k - r * 0.1, 0); ctx.closePath(); ctx.stroke(); } ctx.restore(); ctx.beginPath(); ctx.moveTo(-r * 1.1, 0); ctx.quadraticCurveTo(0, -r * 1.25, r * 1.1, 0); ctx.quadraticCurveTo(0, r * 1.25, -r * 1.1, 0); ctx.closePath(); }
      else if (p.kind === 'ring') { ctx.beginPath(); ctx.arc(0, 0, r * 0.76, 0, TAU); ctx.strokeStyle = rgb(c, al); ctx.lineWidth = r * 0.46; ctx.stroke(); ctx.strokeStyle = rgb(mix(c, WHITE, 0.7), 0.85); ctx.lineWidth = r * 0.12; ctx.beginPath(); ctx.arc(0, 0, r * 0.8, -p.a + 3.4, -p.a + 4.8); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); }
      else { const lx = Math.cos(-p.a - 2.2) * r * 0.36, ly = Math.sin(-p.a - 2.2) * r * 0.36, g = ctx.createRadialGradient(lx, ly, r * 0.06, 0, 0, r); g.addColorStop(0, rgb(mix(c, WHITE, 0.92))); g.addColorStop(0.3, rgb(mix(c, WHITE, 0.32))); g.addColorStop(0.75, rgb(c)); g.addColorStop(1, rgb(mix(c, INK, 0.34))); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = g; ctx.fill(); }
      ctx.strokeStyle = rgb(mix(c, INK, 0.62), 0.8); ctx.lineWidth = line * 1.25; ctx.stroke(); ctx.restore();
    }
    // paints one slice of the cell; make(w, h) gives a canvas to paint it on
    _slice(S, make) {
      const half = PI / (2 * this.folds), ch = Math.cos(half), LEN = Math.sqrt(AY * AY * (ch * ch - 1) + (CELL - 1.2) * (CELL - 1.2)) - AY * ch, hw = Math.sin(half) * LEN + 2.5, k = (OUT / LEN) * S, w = Math.max(2, Math.ceil(hw * 2 * k)), h = Math.max(2, Math.ceil((LEN + 2.5) * k)), cv = make(w, h), x = cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over';
      const g = x.createRadialGradient(w / 2, 0, 0, w / 2, 0, h); g.addColorStop(0, rgb(mix(this.light, WHITE, 0.7))); g.addColorStop(0.55, rgb(this.light)); g.addColorStop(1, rgb(mix(this.light, INK, 0.03))); x.fillStyle = g; x.fillRect(0, 0, w, h); x.setTransform(k, 0, 0, k, w / 2, -AY * k); const lc = Math.cos(this.lean), ls = Math.sin(this.lean); // light shines through from behind
      x.rotate(this.lean); x.globalCompositeOperation = 'multiply'; for (let i = 0; i < 6; i++) { const a = this.th * 0.7 + i * 2.4, d = 20 + (i % 3) * 14, q = 27 + (i % 4) * 5, c = this.wash[i]; x.fillStyle = rgb(mix(c, WHITE, 0.78)); x.beginPath(); for (let j = 0; j < 7; j++) { const b = a * 1.6 + (j / 7) * TAU; x.lineTo(Math.cos(a) * d + Math.cos(b) * q, Math.sin(a) * d + Math.sin(b) * q); } x.closePath(); x.fill(); } // sheets of pale glass at the very back, so no part stays bare
      for (const l of [0, 1]) { x.globalCompositeOperation = 'source-over'; for (const p of this.p) if (p.layer === l && Math.abs(p.x * lc - p.y * ls) < hw + p.r * 1.2 && p.x * ls + p.y * lc > AY - p.r * 1.2) this._piece(x, p); }
      return { cv, k, u: OUT / LEN };
    }
    draw(ctx, w, h, make) {
      ctx.clearRect(0, 0, w, h); const S = Math.min(w, h) / VIEW, dpr = ctx.getTransform ? Math.abs(ctx.getTransform().a) || 1 : 1, s = this._slice(S * dpr, make), n = this.folds * 2, u = s.u; ctx.save(); ctx.translate(w / 2, h / 2); const z = S * (1 + this.pop * 0.35); ctx.scale(z, z);
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, OUT - 1.2, 0, TAU); ctx.clip(); const step = TAU / n;
      for (let o = 0; o < n; o++) { const i = o < n / 2 ? o * 2 : (o - n / 2) * 2 + 1, back = i % 2 ? 0 : 1.5 / (S * dpr) / Math.sin(step / 2); // the plain slices first, a hair too wide; then their mirror images, cut exactly on the mirror line
        // every second one is a mirror image, a touch dimmer like real mirrors
        ctx.save(); ctx.rotate(i * step - PI); if (i % 2) ctx.scale(-1, 1); ctx.beginPath(); ctx.moveTo(0, -back); const e = step / 2, L = OUT * 1.2 + back; ctx.lineTo(Math.sin(e) * L, Math.cos(e) * L - back); ctx.lineTo(-Math.sin(e) * L, Math.cos(e) * L - back); ctx.closePath(); ctx.clip(); ctx.drawImage(s.cv, (-s.cv.width / 2 / s.k) * u, 0, (s.cv.width / s.k) * u, (s.cv.height / s.k) * u); if (i % 2) { ctx.fillStyle = rgb(INK, 0.055); ctx.fillRect(-60, -2, 120, 110); } ctx.restore();
      }
      const f = this.flash < 0.9 ? this.flash / 0.9 : 1; if (f < 1) { const r = OUT * 1.15 * smooth(f), g = ctx.createRadialGradient(0, 0, Math.max(0, r - 26), 0, 0, r + 6); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, `rgba(255,255,255,${0.42 * (1 - f)})`); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(-OUT, -OUT, 2 * OUT, 2 * OUT); }
      const v = ctx.createRadialGradient(0, 0, OUT * 0.78, 0, 0, OUT); v.addColorStop(0, rgb(INK, 0)); v.addColorStop(1, rgb(INK, 0.24)); ctx.fillStyle = v; ctx.fillRect(-OUT, -OUT, 2 * OUT, 2 * OUT); ctx.restore();
      // the rim of the tube, with notches that show how far it has turned
      const br = ctx.createLinearGradient(-OUT, -OUT, OUT, OUT); br.addColorStop(0, rgb([255, 236, 184])); br.addColorStop(0.35, rgb([214, 160, 84])); br.addColorStop(0.6, rgb([238, 200, 128])); br.addColorStop(1, rgb([140, 88, 48])); ctx.lineWidth = 6.4; ctx.strokeStyle = br; ctx.beginPath(); ctx.arc(0, 0, OUT + 1.8, 0, TAU); ctx.stroke(); ctx.lineWidth = 1.1; ctx.strokeStyle = rgb([70, 38, 40], 0.75); ctx.beginPath(); ctx.arc(0, 0, OUT - 1.2, 0, TAU); ctx.stroke(); ctx.strokeStyle = rgb([84, 46, 34], 0.6); ctx.lineWidth = 1.1; ctx.lineCap = 'round'; ctx.beginPath(); for (let i = 0; i < 48; i++) { const a = this.th + (i / 48) * TAU, c = Math.cos(a), q = Math.sin(a), r0 = i % 4 ? 101.4 : 100.2; ctx.moveTo(c * r0, q * r0); ctx.lineTo(c * 103.4, q * 103.4); } ctx.stroke(); ctx.restore();
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, PALETTES, VIEW };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  class KaleidoGlassElement extends HTMLElement {
    static get observedAttributes() { return ['folds', 'palette', 'colors', 'turn', 'backdrop', 'seed', 'decorative']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:320px;height:320px;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;outline:none;cursor:grab}:host([decorative]){cursor:auto;touch-action:auto}:host(.held){cursor:grabbing}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}.ring{position:absolute;border-radius:50%;box-sizing:border-box;border:2px solid var(--kaleido-focus-ring,#2F6FE4);opacity:0;pointer-events:none}:host(:focus-visible) .ring{opacity:1}</style><canvas aria-hidden="true"></canvas><div class="ring"></div>';
      this.canvas = this.shadowRoot.querySelector('canvas'); this.ctx = this.canvas.getContext('2d'); this._ring = this.shadowRoot.querySelector('.ring'); this._new(1 + Math.floor(Math.random() * 2e9)); this._raf = 0; this._visible = true; this._ran = false; this._frame = this._frame.bind(this); this._buf = null;
      this._make = (w, h) => { const b = (this._buf = this._buf || document.createElement('canvas')); if (b.width !== w || b.height !== h) { b.width = w; b.height = h; } return b; };
      const pt = e => { const b = this.getBoundingClientRect(), S = Math.min(b.width, b.height) / VIEW || 1; return [(e.clientX - b.left - b.width / 2) / S, (e.clientY - b.top - b.height / 2) / S]; };
      this._down = e => { if (e.button > 0 || e.isPrimary === false || this.hasAttribute('decorative')) return; const [x, y] = pt(e); if (Math.hypot(x, y) > OUT + 5) return; this._p = { id: e.pointerId, x, y, sx: x, sy: y, t: performance.now(), cx: e.clientX, cy: e.clientY, drag: false }; try { this.setPointerCapture(e.pointerId); } catch (_) { /* synthetic event */ } };
      this._move = e => {
        const p = this._p; if (!p || e.pointerId !== p.id) return; if (e.pointerType === 'mouse' && !(e.buttons & 1)) { this._up({ type: 'pointercancel', pointerId: e.pointerId }); return; } const [x, y] = pt(e), now = performance.now(); if (!p.drag) { if (Math.hypot(e.clientX - p.cx, e.clientY - p.cy) < (e.pointerType === 'mouse' ? 4 : 9)) return; p.drag = true; p.x = x; p.y = y; p.t = now; this.scene.grab(); this.classList.add('held'); }
        const r = Math.max(34, Math.hypot(p.x, p.y)), d = Math.hypot(p.x, p.y) || 1, da = ((x - p.x) * -p.y + (y - p.y) * p.x) / d / r; this.scene.drag(clamp(da, -1, 1), (now - p.t) / 1000); p.x = x; p.y = y; p.t = now; this._wake(); // the part of the move that goes around the middle
      };
      this._up = e => { const p = this._p; if (!p || e.pointerId !== p.id) return; this._p = null; this.classList.remove('held'); if (p.drag) { this.scene.release(e.type !== 'pointerup' || performance.now() - p.t > 90); // a scroll that takes over is not a flick
        if (this.scene.reduced) { this.scene.release(true); this.scene._rest(); }
        this._wake(); } else if (e.type === 'pointerup') this.knock(); };
      this._click = e => { if (!e.detail && !this.hasAttribute('decorative')) this.knock(); };
      this._key = e => { if (this.hasAttribute('decorative')) return; const k = { ArrowRight: 0.09, ArrowLeft: -0.09 }[e.key]; if (k) { e.preventDefault(); if (Math.abs(this.scene.push) < 1.2) this.spin(k); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) this.knock(); } };
      this._rm = () => { this.scene.reduced = reducedQ.matches; if (this.scene.reduced && !this.scene.held) { this.scene.w = this.scene.push = 0; this.scene._rest(); } this._wake(); }; this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _new(seed) { this.scene = new Scene({ seed, reduced: reducedQ ? reducedQ.matches : false }); }
    _fit() { const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return; const d = Math.min(window.devicePixelRatio || 1, 3), W = Math.round(w * d), H = Math.round(h * d); if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; } this._d = d; this._w = w; this._h = h; const r = (Math.min(w, h) / VIEW) * 107, k = this._ring.style; k.width = k.height = 2 * r + 'px'; k.left = w / 2 - r + 'px'; k.top = h / 2 - r + 'px'; this._paint(); }
    _paint() { if (!this._w) return; this.ctx.setTransform(this._d, 0, 0, this._d, 0, 0); this.scene.draw(this.ctx, this._w, this._h, this._make); }
    _aria() {
      const d = this.hasAttribute('decorative'), S = (k, v) => { if (!this.hasAttribute(k)) { this.setAttribute(k, v); (this._mine = this._mine || {})[k] = v; } }, D = k => { if (this._mine && this._mine[k] === this.getAttribute(k)) { this.removeAttribute(k); delete this._mine[k]; } };
      if (d) { D('role'); D('tabindex'); D('aria-label'); this.setAttribute('aria-hidden', 'true'); } else { this.removeAttribute('aria-hidden'); S('role', 'button'); S('tabindex', '0'); S('aria-label', 'Kaleidoscope. Press to make the glass jump, arrow keys turn it'); }
    }
    _evts() { return [['pointerdown', this._down], ['pointermove', this._move], ['pointerup', this._up], ['pointercancel', this._up], ['lostpointercapture', this._up], ['click', this._click], ['keydown', this._key]]; }
    connectedCallback() {
      for (const k of ['palette', 'folds']) if (Object.prototype.hasOwnProperty.call(this, k)) { const v = this[k]; delete this[k]; this[k] = v; } // set before the script had loaded
      this._aria(); for (const [n, f] of this._evts()) this.addEventListener(n, f); document.addEventListener('visibilitychange', this._vis); if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => { this._fit(); this._wake(); }); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._fit(); this._wake();
    }
    disconnectedCallback() {
      this._connected = false; this._stop(); this._p = null; this.classList.remove('held'); if (this.scene.held) this.scene.release(true); for (const [n, f] of this._evts()) this.removeEventListener(n, f); document.removeEventListener('visibilitychange', this._vis); if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm); if (this._ro) { this._ro.disconnect(); this._ro = null; } if (this._io) { this._io.disconnect(); this._io = null; }
    }
    attributeChangedCallback(n, o, v) {
      if (o === v) return; if (n === 'seed') { this._new(Math.max(1, parseInt(v, 10) || 1)); for (const k of ['folds', 'turn', 'backdrop', 'palette']) if (this.hasAttribute(k)) this.attributeChangedCallback(k, null, this.getAttribute(k)); if (this.hasAttribute('colors')) this.attributeChangedCallback('colors', null, this.getAttribute('colors')); return; }
      const s = this.scene; if (n === 'folds') s.folds = clamp(Math.round(parseFloat(v)) || 6, 3, 12); else if (n === 'turn') { const k = parseFloat(v); s.turn = isFinite(k) ? clamp(k, -4, 4) : 1; if (!this._ran) s.w = s.reduced ? 0 : 0.24 * s.turn; } else if (n === 'backdrop') s.light = parse(v, LIGHT); else if (n === 'decorative') { if (this._connected) this._aria(); } else { const c = this.getAttribute('colors'); s.setPalette(this.getAttribute('palette')); if (c) s.setColors(c); if (!this._ran) { for (const p of s.p) p.c = p.to; s.wash = s.wash.map((_, i) => s.cols[(i * 2 + 1) % s.cols.length]); } } if (!this._ran) this._paint(); this._wake(); this._once();
    }
    _once() { if (this._connected && !this._raf && this._visible) this._paint(); }
    get folds() { return this.scene.folds; } set folds(v) { this.setAttribute('folds', String(v)); } get palette() { return this.getAttribute('palette') || 'jewel'; } set palette(v) { this.setAttribute('palette', v); }
    knock(k) { this.scene.knock(k); this.dispatchEvent(new CustomEvent('knock', { bubbles: true })); this._wake(); } spin(t) { this.scene.spin(t); this._wake(); }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) { this._raf = 0; this._ran = true; const dt = Math.max(0, now - this._last) / 1000; this._last = now; this.scene.update(dt); this._paint(); if (this.scene.busy && !this._raf && this._connected && this._visible && !document.hidden) this._raf = requestAnimationFrame(this._frame); }
  }
  KaleidoGlassElement.Scene = Scene; root.KaleidoGlass = KaleidoGlassElement;
  if (!customElements.get('kaleido-glass')) customElements.define('kaleido-glass', KaleidoGlassElement);
})(typeof window !== 'undefined' ? window : globalThis);
