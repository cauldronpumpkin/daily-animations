/*!
 * <cleo-chameleon> — Cleo is what Cleo eats. Tap anywhere to let a coloured bug fly in: both eyes lock on,
 * the tongue shoots out, and the bug's colour washes over Cleo from nose to tail.
 * One canvas, springs and curves. No dependencies, one file.
 *
 *   <script src="cleo-chameleon.js"></script>
 *   <cleo-chameleon style="width:300px;height:300px"></cleo-chameleon>
 *
 * Attributes: color="#35BF8B" (Cleo's colour; change it and it washes over the body), bugs="auto | tap | off"
 *             (auto: one also drops by now and then), menu="#FF6B5E,#FFB627,…" (bug colours, in turn), decorative
 * Properties: el.color, el.mood (read only: idle, hunting, happy)
 * Methods:    el.feed(color, x, y) (all optional; x and y from 0 to 1 across the picture), el.blink()
 * Events:     "catch" (detail.color), "moodchange" (detail.mood)
 * CSS:        --cleo-focus-ring
 * Eyes move on their own and follow the pointer. Pauses off screen, honours prefers-reduced-motion.
 * The scene engine (CleoChameleon.Scene) also runs in Node, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, PI = Math.PI;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const rgb = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
  const hex = c => '#' + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('').toUpperCase();
  const noise = (t, s) => Math.sin(t * 1.3 + s * 5.1) * 0.5 + Math.sin(t * 2.17 + s * 2.3) * 0.3 + Math.sin(t * 3.7 + s * 9.7) * 0.2;
  const WHITE = [255, 255, 255], DARK = [26, 22, 62], EYE = [30, 24, 48], LEAF = [94, 176, 92], BARK = [139, 98, 74];
  let probe = null;
  function parse(c, d) { // any CSS colour in the browser, hex or rgb() in Node
    if (!c) return d; if (Array.isArray(c)) return c; let s = String(c).trim(), m;
    if (typeof document !== 'undefined' && !/^#|^rgb/i.test(s)) { probe = probe || document.createElement('canvas').getContext('2d'); if (probe) { probe.fillStyle = '#010203'; probe.fillStyle = s; if (probe.fillStyle !== '#010203') s = probe.fillStyle; } }
    if ((m = /^#([0-9a-f]{3,8})$/i.exec(s))) { let h = m[1]; if (h.length < 6) h = [...h].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
    if ((m = /^rgba?\(([^)]+)\)/i.exec(s))) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); if (v.length >= 3 && v.every(isFinite)) return v.slice(0, 3); }
    return d;
  }
  const splitColors = s => String(s).match(/[a-z-]+\([^)]*\)|[^,\s][^,]*/gi) || [];
  const START = [53, 191, 139], MENU = ['#FF6B5E', '#FFB627', '#3AA5F0', '#9A74F2', '#FF74B1', '#35BF8B'].map(c => parse(c));
  // the picture is 260 units wide; Cleo is drawn in body units and placed with OX, OY and K
  // the colours seen along a line from the mouth: list of [distance, colour], for every front that is on its way
  function fronts(old, waves) {
    const S = [[0, null]]; let last = 0; for (let i = waves.length - 1; i >= 0; i--) { const w = waves[i], under = i ? waves[i - 1].c : old, from = Math.max(last, w.r - 40), to = Math.max(from, w.r), start = w.r < 40 ? mix(under, w.c, w.r / 40) : w.c; if (S[0][1] == null) S[0][1] = start; S.push([from, start], [(from + to) / 2, mix(mix(under, start, 0.55), WHITE, 0.5)], [to, under]); last = to; }
    if (S[0][1] == null) S[0][1] = old; return S;
  }
  const VIEW = 260, K = 0.77, OX = -32, OY = 6, NECK = [24, 0], MOUTH = [101, 9], LIP = [103, 14], THROAT = [80, 14], JAW = [58, 12];

  class Scene {
    constructor(o = {}) {
      this.reduced = !!o.reduced; this.bugsMode = o.bugs || 'auto'; this.menu = MENU; if (o.menu) this.setMenu(o.menu); this.skin = parse(o.color, START); this.old = this.skin; this.waves = []; this.hw = this.hh = 130; this.next = 0;
      this.t = 0; this.mood = 'idle'; this.bugs = []; this.ptr = null; this.visit = 2.4; this.happy = 0; this.act = null; this.at = 0; this.tongue = 0; this.tip = [0, 0]; this.catch = null;
      this.ha = 0; this.hv = 0; this.lean = 0; this.leanV = 0; this.bob = 0; this.bobV = 0; this.jaw = 0; this.curl = 0; this.curlV = 0; this.joy = 0; this.bl = [0, 0]; this.blT = [2.1, 3.4]; this.shut = [0, 0]; this.eyes = [{ x: 0.7, y: -0.1, tx: 0.7, ty: -0.1, n: 1 }, { x: 0.3, y: -0.6, tx: 0.3, ty: -0.6, n: 1.7 }]; this.seed = 1; this.events = [];
    }
    _rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
    setMenu(m) { const c = (Array.isArray(m) ? m : splitColors(m)).map(x => parse(x, null)).filter(Boolean); this.menu = c.length ? c : MENU; }
    setColor(c, jump) { const n = c == null || c === '' ? START : parse(c, this.skin); if (jump) { this.skin = this.old = n; this.waves = []; } else this._wash(n); }
    calm() { this.bugs = []; this.catch = null; this.act = null; this.tongue = 0; this.bl = [0, 0]; this.shut = [0, 0]; this.happy = this.joy = this.jaw = 0; } // for reduced motion, switched on at any moment
    _wash(n) { if (hex(n) === hex(this.skin)) return; if (this.waves.length > 4) this.old = this.waves.shift().c; this.skin = n; this.waves.push({ c: n, r: 0 }); } // colours can chase each other
    setPointer(x, y) { this.ptr = [x, y]; } clearPointer() { this.ptr = null; }
    // a bug flies in from (x, y), or from the edge of the picture
    feed(color, x, y) {
      if (this.reduced) { const c = this._pick(color); this._wash(c); this.events.push(c); return; }
      if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x + y)) x = y = null;
      if (this.bugs.length >= 5) return; const c = this._pick(color); const own = x == null; if (own) { x = this.hw + 14; y = Math.max(-this.hh, -130) * lerp(0.5, 0.85, this._rnd()); }
      const a = lerp(-1.02, 0.12, this._rnd()), d = lerp(50, 74, this._rnd()), m = this._w(MOUTH); let hx = m[0] + Math.cos(a) * d, hy = m[1] + Math.sin(a) * d; if (!own && this._reach(x, y)) { hx = x; hy = y; }
      this.bugs.push({ c, x, y, vx: own ? -70 : 0, vy: 0, hx: clamp(hx, -20, 116), hy: clamp(hy, -112, 62), age: 0, own, s: this._rnd() * 9, near: 0, ang: 0, k: 1 });
    }
    _pick(color) { if (color) return parse(color, this.menu[0]); let c = this.menu[this.next++ % this.menu.length]; const busy = this.bugs.length ? this.bugs[this.bugs.length - 1].c : this.skin; if (hex(c) === hex(busy) && this.menu.length > 1) c = this.menu[this.next++ % this.menu.length]; return c; }
    _reach(x, y) { const m = this._w(MOUTH), dx = x - m[0], dy = y - m[1], d = Math.hypot(dx, dy), a = Math.atan2(dy, dx); return d > 26 && d < 150 && a > -1.5 && a < 0.75 && Math.abs(x) < 122 && Math.abs(y) < 122; }
    _w(p) { return [OX + p[0] * K, OY + p[1] * K]; }
    // a point on the head, in picture units
    _headPt(p) { const c = Math.cos(this.ha), s = Math.sin(this.ha), x = p[0] - NECK[0], y = p[1] - NECK[1]; return this._w([NECK[0] + this.lean + x * c - y * s, NECK[1] + this.bob + x * s + y * c]); }
    blink() { if (!this.reduced) this.bl = [Math.max(this.bl[0], 1), Math.max(this.bl[1], 1)]; }
    get target() { let b = null; for (const g of this.bugs) if (g !== this.catch && (!b || g.near > b.near)) b = g; return b; }
    get busy() {
      if (!this.reduced) return true; return this.waves.length > 0 || Math.abs(this.eyes[0].x - this.eyes[0].tx) + Math.abs(this.eyes[0].y - this.eyes[0].ty) + Math.abs(this.eyes[1].x - this.eyes[1].tx) + Math.abs(this.eyes[1].y - this.eyes[1].ty) > 0.01;
    }
    update(dt) { dt = clamp(dt || 0, 0, 0.1); let left = dt; while (left > 1e-6) { const q = Math.min(left, 1 / 120); left -= q; this._step(q); } const e = this.events; this.events = []; return e; }
    _step(q) {
      const red = this.reduced, ap = (c, t, r) => c + (t - c) * (1 - Math.exp(-r * q)); this.t += q; const t = this.t; for (const w of this.waves) w.r += q * (w.r > 190 ? 420 : 260); while (this.waves.length && this.waves[0].r > 450) this.old = this.waves.shift().c;
      if (this.bugsMode === 'auto' && !red && !this.bugs.length && !this.act) { this.visit -= q; if (this.visit < 0) { this.visit = lerp(4.5, 8, this._rnd()); this.feed(); } } else if (this.act) this.visit = Math.max(this.visit, 3.6);
      // ---- bugs ----
      for (const b of this.bugs) {
        if (b === this.catch) continue; b.age += q; const far = Math.hypot(b.hx - b.x, b.hy - b.y), wob = 1 - 0.65 * b.near, gx = b.hx + noise(t * 1.7, b.s) * 13 * wob, gy = b.hy + noise(t * 1.9, b.s + 4) * 11 * wob, k = 16, sp = Math.hypot(gx - b.x, gy - b.y), lim = Math.min(1, 62 / Math.max(1, sp));
        b.vx += ((gx - b.x) * lim * k - b.vx * 6.4) * q; b.vy += ((gy - b.y) * lim * k - b.vy * 6.4) * q; b.x += b.vx * q; b.y += b.vy * q; b.ang = ap(b.ang, clamp(b.vx * 0.012, -0.5, 0.5), 9); if (far < 24 && b.age > 0.7) b.near = Math.min(1, b.near + q / 0.7);
      }
      // ---- hunting: aim, a held breath, the shot, the swallow ----
      const g = this.catch || this.target; this.at += q;
      if (!this.act && g && g.near > 0.35) { this.act = 'aim'; this.at = 0; }
      if (this.act === 'aim' && (!g || this.at > 0.75 && g.near >= 1)) { if (g) { this.act = 'shot'; this.at = 0; this.catch = g; this.from = [g.x, g.y]; this.hv -= 1.2; this.leanV += 150; } else this.act = null; }
      if (this.act === 'shot') { const out = 0.105, hold = 0.05, back = 0.29, b = this.catch; let u; if (this.at < out) u = 1 - Math.pow(1 - this.at / out, 2); else if (this.at < out + hold) u = 1; else u = 1 - Math.pow(Math.min(1, (this.at - out - hold) / back), 1.7); this.tongue = Math.max(0.0001, u); const lip = this._headPt(LIP), inn = this._headPt(THROAT), a = (this.inside = u < 0.14) ? inn : lip, z = u < 0.14 ? lip : this.from, v = u < 0.14 ? u / 0.14 : (u - 0.14) / 0.86; this.tip = [lerp(a[0], z[0], v), lerp(a[1], z[1], v)]; // out from deep inside, over the lip
        if (this.at >= out) { b.x = this.tip[0]; b.y = this.tip[1]; b.k = lerp(0.72, 1, smooth(u / 0.3)); b.stuck = true; }
        if (this.at >= out + hold + back) { this.tongue = 0; this.bugs = this.bugs.filter(x => x !== b); this.catch = null; this.act = 'eat'; this.at = 0; this.happy = 1.5; this.bobV += 34; this.curlV += 5; this._wash(b.c); this.events.push(b.c); } }
      if (this.act === 'eat' && this.at > 0.55) this.act = null;
      this.happy = Math.max(0, this.happy - q); this.joy = ap(this.joy, this.happy > 0.15 && this.act !== 'aim' && this.act !== 'shot' ? 1 : 0, 10); this.mood = this.act === 'aim' || this.act === 'shot' ? 'hunting' : this.happy > 0 ? 'happy' : 'idle';
      // ---- eyes: each on its own, until there is something to eat ----
      const second = this.bugs.find(b => b !== g);
      this.eyes.forEach((e, i) => {
        const at = g ? (i && second && this.act !== 'aim' && this.act !== 'shot' ? second : g) : null, hp = this._headPt(i ? [84, -27] : [63, -13]);
        const see = at ? [at.x, at.y] : this.ptr && (i === 0 || Math.sin(t * 0.7) > -0.4) ? this.ptr : null;
        if (see) { const dx = see[0] - hp[0], dy = see[1] - hp[1], d = Math.hypot(dx, dy) || 1, r = Math.min(1, d / 30), c = Math.cos(-this.ha), s = Math.sin(-this.ha); e.tx = ((dx * c - dy * s) / d) * r; e.ty = ((dx * s + dy * c) / d) * r; e.n = 0.5 + i * 0.4; }
        else if (red) { e.tx = 0.75; e.ty = i ? -0.35 : 0; } else { e.n -= q; if (e.n < 0) { const a = this._rnd() * TAU, r = 0.35 + 0.65 * this._rnd(); e.tx = Math.cos(a) * r; e.ty = Math.sin(a) * r; e.n = 0.7 + 2.1 * this._rnd(); } }
        const r = g ? 14 : 8; e.x = ap(e.x, e.tx, r); e.y = ap(e.y, e.ty, r);
        this.blT[i] -= q; if (this.blT[i] < 0 && !red) { this.blT[i] = 2.4 + 3.4 * this._rnd(); if (this.act !== 'aim' && this.act !== 'shot') this.bl[i] = 1; } this.bl[i] = Math.max(0, this.bl[i] - q / 0.26); this.shut[i] = Math.sin(this.bl[i] * PI);
      });
      // ---- body: a slow rocking, the way chameleons walk on the spot ----
      const aim = g && (this.act === 'aim' || this.act === 'shot') ? g : null; let ha = red ? 0 : noise(t * 0.5, 3) * 0.045 - 0.04 * this.joy; if (aim) { const p = this._w(NECK), at = this.act === 'shot' ? this.from : [aim.x, aim.y]; ha = clamp(Math.atan2(at[1] - p[1], at[0] - p[0]) - 0.09, -0.62, 0.4) * 0.86; }
      this.hv += (90 * (ha - this.ha) - 15 * this.hv) * q; this.ha += this.hv * q; const wait = this.act === 'aim' ? smooth(this.at / 0.6) : 0, rock = red ? 0 : Math.sin(t * 1.5 + Math.sin(t * 3) * 0.35) * 2.1 * (1 - wait * 0.8);
      this.leanV += (120 * (rock + (this.act === 'shot' ? 8 : -10 * wait) - this.lean) - 15 * this.leanV) * q; this.lean += this.leanV * q; this.bobV += (150 * ((red ? 0 : Math.sin(t * 1.9) * 0.9) + wait * 1.4 - this.bob) - 13 * this.bobV) * q; this.bob += this.bobV * q;
      this.jaw = ap(this.jaw, this.act === 'shot' ? 1 : this.act === 'aim' ? 0.72 * smooth((this.at - 0.5) / 0.2) : this.act === 'eat' ? 0.34 * Math.max(0, Math.sin(this.at * 23)) : 0, 26);
      const cg = (red ? 0 : noise(t * 0.8, 7) * 0.16) + 0.3 * this.joy - 0.42 * wait; this.curlV += (44 * (cg - this.curl) - 6.5 * this.curlV) * q; this.curl += this.curlV * q;
    }
    // ---- drawing ----
    // the skin colour as paint: while a new colour spreads from the mouth it is a gradient, so every part changes in step
    _paint(ctx, to, amt, a = 1, ox = 0, oy = 0) {
      const f = c => rgb(mix(c, to, amt), a), W = this.waves; if (!W.length) return f(this.skin); const mx = MOUTH[0] - ox, my = MOUTH[1] - oy; const R = 260, g = ctx.createRadialGradient(mx, my, 0, mx, my, R); for (const [d, c] of fronts(this.old, W)) if (d <= R + 40) g.addColorStop(clamp(d / R, 0, 1), f(c)); return g;
    }
    _at(d) { const S = fronts(this.old, this.waves); for (let i = 1; i < S.length; i++) if (d < S[i][0]) return mix(S[i - 1][1], S[i][1], (d - S[i - 1][0]) / (S[i][0] - S[i - 1][0])); return S[S.length - 1][1]; }
    _limb(ctx, a, b, c, w0, w1, amt) { // hip, knee, foot
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; const N = 9; const pt = u => { const v = 1 - u; return [v * v * a[0] + 2 * v * u * b[0] + u * u * c[0], v * v * a[1] + 2 * v * u * b[1] + u * u * c[1]]; }, L = [], R = [];
      for (let i = 0; i <= N; i++) { const u = i / N, p = pt(u), q = pt(Math.min(1, u + 0.02)), o = pt(Math.max(0, u - 0.02)), d = Math.atan2(q[1] - o[1], q[0] - o[0]), r = lerp(w0, w1, smooth(u)) / 2; L.push([p[0] + Math.sin(d) * r, p[1] - Math.cos(d) * r]); R.push([p[0] - Math.sin(d) * r, p[1] + Math.cos(d) * r]); }
      ctx.beginPath(); L.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); R.reverse().forEach(p => ctx.lineTo(p[0], p[1])); ctx.closePath(); ctx.moveTo(a[0] + w0 / 2, a[1]); ctx.arc(a[0], a[1], w0 / 2, 0, TAU); ctx.moveTo(c[0] + w1 / 2, c[1]); ctx.arc(c[0], c[1], w1 / 2, 0, TAU); ctx.fillStyle = this._paint(ctx, DARK, amt); ctx.fill();
    }
    _foot(ctx, x, y, amt, rot) { // two mitten toes, one on each side of the branch
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); for (const [dx, w, a] of [[5.4, 5.6, -0.16], [-4.6, 6, 0.16]]) { const p = this._paint(ctx, DARK, amt, 1, x + dx, y + 3), e = this._paint(ctx, DARK, amt + 0.24, 1, x + dx, y + 3); ctx.save(); ctx.translate(dx, 3.4); ctx.rotate(a); ctx.beginPath(); ctx.roundRect(-w, -6.8, w * 2, 18, w * 0.92); ctx.fillStyle = p; ctx.fill(); ctx.strokeStyle = e; ctx.lineWidth = 1; ctx.stroke(); ctx.restore(); } ctx.restore();
    }
    _branch(ctx) {
      const y = x => 55 - x * 0.03 + Math.sin(x * 0.021 + 0.5) * 4; this._by = y; const top = [], bot = []; for (let i = 0; i <= 44; i++) { const x = -119 + 321 * (0.5 - 0.5 * Math.cos((i / 44) * PI)), e = Math.min(1, (x + 119) / 7, (202 - x) / 6), k = lerp(6.4, 8.2, smooth((202 - x) / 60)), r = k * Math.sqrt(clamp(e * (2 - e), 0, 1)) + Math.sin(x * 0.11) * 0.7; top.push([x, y(x) - r]); bot.push([x, y(x) + r]); }
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = rgb(mix(BARK, DARK, 0.18)); ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(142, y(142)); ctx.quadraticCurveTo(162, 40, 172, 22); ctx.stroke();
      ctx.beginPath(); top.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); bot.reverse().forEach(p => ctx.lineTo(p[0], p[1])); ctx.closePath(); const g = ctx.createLinearGradient(0, 44, 0, 66); g.addColorStop(0, rgb(mix(BARK, WHITE, 0.14))); g.addColorStop(1, rgb(mix(BARK, DARK, 0.3))); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = g; ctx.lineWidth = 3; ctx.stroke();
      ctx.strokeStyle = rgb(mix(BARK, WHITE, 0.34), 0.7); ctx.lineWidth = 1.7; for (const [a, b] of [[-104, -80], [52, 98], [116, 134]]) { ctx.beginPath(); for (let x = a; x <= b; x += 6) ctx.lineTo(x, y(x) - 3.6); ctx.stroke(); } ctx.strokeStyle = rgb(mix(BARK, DARK, 0.45), 0.55); for (const [a, b] of [[-20, 4], [78, 112]]) { ctx.beginPath(); for (let x = a; x <= b; x += 6) ctx.lineTo(x, y(x) + 3.4); ctx.stroke(); }
      const br = this.reduced ? 0 : 1, sway = Math.sin(this.t * 1.1) * 0.05 * br + this.bob * 0.008; for (const [x, yy, a, s, d] of [[172, 23, -0.75, 1.05, 0], [168, 32, 0.25, 0.82, 0.12], [128, y(128) - 6, -1.75, 0.72, 0.05]]) this._leaf(ctx, x, yy, a + sway * (1 + s), s, d);
    }
    _leaf(ctx, x, y, a, s, d) { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s); const c = mix(LEAF, DARK, d); ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(8, -15, 26, -14, 38, 0); ctx.bezierCurveTo(26, 10, 9, 11, 0, 0); ctx.closePath(); ctx.fillStyle = rgb(c); ctx.fill(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(18, -1, 38, 0); ctx.bezierCurveTo(26, 10, 9, 11, 0, 0); ctx.fillStyle = rgb(mix(c, DARK, 0.16)); ctx.fill(); ctx.strokeStyle = rgb(mix(c, WHITE, 0.4), 0.8); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(2, 0); ctx.quadraticCurveTo(16, -1.4, 31, -0.2); ctx.stroke(); ctx.restore(); }
    _tail(ctx) { // a tapering spiral: the curl decides how tightly it winds
      const N = 60, len = 236, P = []; let x = -66 + this.lean * 0.8, y = 13 + this.bob * 0.6, a = PI * 0.83, tight = 1 + 0.2 * this.curl; for (let i = 0; i <= N; i++) { const u = i / N, r = lerp(12.5, 2.2, Math.pow(u, 0.74)); P.push([x, y, a, r]); const ds = len / N, k = lerp(0.0085, 0.032, smooth(u * 1.6)) * tight + 0.095 * Math.pow(u, 4.2) * tight; a -= k * ds; x += Math.cos(a) * ds; y += Math.sin(a) * ds; }
      if (this.waves.length) { this._tailWave(ctx, P, len); return; }
      const L = P.map(p => [p[0] + Math.sin(p[2]) * p[3], p[1] - Math.cos(p[2]) * p[3]]), R = P.map(p => [p[0] - Math.sin(p[2]) * p[3], p[1] + Math.cos(p[2]) * p[3]]).reverse(), e = P[N]; ctx.beginPath(); L.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.arc(e[0], e[1], e[3], e[2] - PI / 2, e[2] + PI / 2); R.forEach(p => ctx.lineTo(p[0], p[1])); ctx.closePath();
      ctx.fillStyle = this._paint(ctx, DARK, 0.07); ctx.fill(); ctx.strokeStyle = this._paint(ctx, DARK, 0.34); ctx.lineWidth = 1; ctx.stroke();
      ctx.lineCap = 'round'; ctx.strokeStyle = this._paint(ctx, WHITE, 0.36); for (let i = 7; i < N - 5; i += 5) { const p = P[i], w = p[3] * 0.62; ctx.lineWidth = Math.max(1, p[3] * 0.34); ctx.beginPath(); ctx.moveTo(p[0] + Math.sin(p[2]) * w, p[1] - Math.cos(p[2]) * w); ctx.lineTo(p[0] - Math.sin(p[2]) * w * 0.1, p[1] + Math.cos(p[2]) * w * 0.1); ctx.stroke(); }
    }
    _tailWave(ctx, P, len) { // while colours are on their way they run along the tail, round every turn of the curl
      const N = P.length - 1, d0 = 168, ed = (p, s) => [p[0] + Math.sin(p[2]) * p[3] * s, p[1] - Math.cos(p[2]) * p[3] * s], e = P[N]; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const [w, dk] of [[2, 0.34], [0, 0.07]]) { ctx.fillStyle = rgb(mix(this._at(d0 + len), DARK, dk)); ctx.beginPath(); ctx.arc(e[0], e[1], e[3] + w / 4, 0, TAU); ctx.fill(); for (let i = N - 1; i >= 0; i--) { const a = P[i], b = P[i + 1], c = rgb(mix(this._at(d0 + (len * i) / N), DARK, dk)), q = [ed(a, 1), ed(b, 1), ed(b, -1), ed(a, -1)]; ctx.beginPath(); q.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.fillStyle = ctx.strokeStyle = c; ctx.fill(); if (w) { ctx.lineWidth = 1; ctx.stroke(); } else { ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); const m = 0.94; ctx.beginPath(); ctx.moveTo(...ed(b, m)); ctx.lineTo(...ed(b, -m)); ctx.stroke(); } } }
      for (let i = 7; i < N - 5; i += 5) { const p = P[i]; ctx.strokeStyle = rgb(mix(this._at(d0 + (len * i) / N), WHITE, 0.36)); ctx.lineWidth = Math.max(1, p[3] * 0.34); ctx.beginPath(); ctx.moveTo(...ed(p, 0.62)); ctx.lineTo(...ed(p, -0.062)); ctx.stroke(); }
    }
    _eye(ctx, i, x, y, R) { // a turret: rings that lean the way it looks, with a small bright eye on top
      const e = this.eyes[i], hap = i ? 0 : this.joy, shut = clamp(Math.max(this.shut[i], this.joy), 0, 1); ctx.fillStyle = this._paint(ctx, DARK, 0.34); ctx.beginPath(); ctx.arc(x, y + 0.6, R + 1, 0, TAU); ctx.fill(); ctx.fillStyle = this._paint(ctx, DARK, i ? 0.12 : 0.04); ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
      for (const [k, w, a] of [[0.13, 0.82, 0.13], [0.24, 0.66, 0.24]]) { ctx.fillStyle = this._paint(ctx, WHITE, a); ctx.beginPath(); ctx.arc(x + e.x * R * k, y + e.y * R * k, R * w, 0, TAU); ctx.fill(); }
      const ex = x + e.x * R * 0.36, ey = y + e.y * R * 0.36, r = R * 0.47, open = 1 - smooth(shut / 0.86); // the lids are skin: they close over the eye, and only a fine rim is dark
      ctx.globalAlpha = smooth(open * 1.6); ctx.fillStyle = this._paint(ctx, DARK, 0.3); ctx.beginPath(); ctx.arc(ex, ey, r + 0.9, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; ctx.fillStyle = this._paint(ctx, WHITE, 0.24); ctx.beginPath(); ctx.arc(ex, ey, r, 0, TAU); ctx.fill();
      if (open > 0.03) { ctx.fillStyle = this._paint(ctx, DARK, 0.3); ctx.beginPath(); ctx.ellipse(ex, ey, r, Math.min(r, r * open + 0.8), 0, 0, TAU); ctx.fill(); ctx.save(); ctx.beginPath(); ctx.ellipse(ex, ey, r, r * open, 0, 0, TAU); ctx.clip(); ctx.fillStyle = '#fff'; ctx.fillRect(ex - r, ey - r, 2 * r, 2 * r); const pr = r * (this.mood === 'hunting' ? 0.6 : 0.72), px = ex + e.x * (r - pr) * 0.9, py = ey + e.y * (r - pr) * 0.9; ctx.fillStyle = rgb(EYE); ctx.beginPath(); ctx.arc(px, py, pr, 0, TAU); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px - pr * 0.32, py - pr * 0.38, pr * 0.33, 0, TAU); ctx.fill(); ctx.restore(); }
      const ln = smooth((shut - 0.74) / 0.12); if (ln > 0.01) { ctx.strokeStyle = rgb(EYE, ln); ctx.lineWidth = R * 0.14; ctx.lineCap = 'round'; const b = lerp(R * 0.12, -R * 0.5, hap || this.joy); ctx.beginPath(); ctx.moveTo(ex - r * 0.95, ey + R * 0.16 * this.joy); ctx.quadraticCurveTo(ex, ey + b * 1.5 + R * 0.16 * this.joy, ex + r * 0.95, ey + R * 0.16 * this.joy); ctx.stroke(); }
    }
    _headPath(ctx) { ctx.beginPath(); ctx.moveTo(14, 20); ctx.bezierCurveTo(30, 25, 48, 22, 62, 17.5); ctx.bezierCurveTo(78, 16, 92, 15, 100, 12.5); ctx.bezierCurveTo(108, 9, 108, -1, 101, -7); ctx.bezierCurveTo(94, -14, 88, -24, 78, -33); ctx.bezierCurveTo(64, -46, 42, -62, 24, -66); ctx.bezierCurveTo(15, -67, 13, -60, 13, -52); ctx.bezierCurveTo(13, -40, 6, -28, -2, -18); ctx.bezierCurveTo(-6, 0, 2, 14, 14, 20); ctx.closePath(); }
    _head(ctx) {
      ctx.save(); ctx.translate(NECK[0] + this.lean, NECK[1] + this.bob); ctx.rotate(this.ha); ctx.translate(-NECK[0], -NECK[1]); const j = this.jaw * 0.34;
      this._eye(ctx, 1, 82, -26, 13.5);
      // the mouth: pink inside, and a lower jaw that swings down
      if (j > 0.004) { ctx.fillStyle = rgb([148, 34, 74]); ctx.beginPath(); ctx.moveTo(JAW[0], JAW[1]); ctx.lineTo(102, 9); const c = Math.cos(j), s = Math.sin(j); ctx.lineTo(JAW[0] + 40 * c - 3 * s, JAW[1] + 40 * s + 3 * c); ctx.closePath(); ctx.fill(); }
      ctx.save(); ctx.translate(JAW[0], JAW[1]); ctx.rotate(j); ctx.translate(-JAW[0], -JAW[1]); ctx.beginPath(); ctx.moveTo(36, 12); ctx.lineTo(60, 12); ctx.bezierCurveTo(76, 13, 90, 12, 98, 10.5); ctx.bezierCurveTo(100, 18, 84, 25.5, 66, 27); ctx.bezierCurveTo(48, 29, 34, 26, 24, 20); ctx.closePath(); ctx.fillStyle = this._paint(ctx, WHITE, 0.3); ctx.fill(); ctx.strokeStyle = this._paint(ctx, DARK, 0.34); ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
      if (this.tongue > 0) this._tongue(ctx); // under the upper lip, over the lower one
      this._headPath(ctx); ctx.fillStyle = this._paint(ctx, DARK, 0); ctx.fill(); ctx.strokeStyle = this._paint(ctx, DARK, 0.34); ctx.lineWidth = 1; ctx.stroke();
      ctx.save(); this._headPath(ctx); ctx.clip(); ctx.strokeStyle = this._paint(ctx, WHITE, 0.32); ctx.lineCap = 'round'; ctx.lineWidth = 4.2; ctx.beginPath(); ctx.moveTo(23, -57); ctx.bezierCurveTo(42, -52, 62, -40, 76, -26); ctx.stroke(); ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(21, -42); ctx.quadraticCurveTo(30, -38, 38, -32); ctx.stroke(); ctx.beginPath(); ctx.moveTo(15, -28); ctx.quadraticCurveTo(24, -24, 31, -18); ctx.stroke();
      const sh = ctx.createLinearGradient(-6, 0, 22, 0); sh.addColorStop(0, rgb(DARK, 0.2)); sh.addColorStop(1, rgb(DARK, 0)); ctx.fillStyle = sh; ctx.fillRect(-10, -70, 36, 100); ctx.restore();
      ctx.fillStyle = this._paint(ctx, [255, 206, 190], 0.26 + 0.3 * this.joy); ctx.beginPath(); ctx.ellipse(52, 11, 6.4, 3.9, -0.1, 0, TAU); ctx.fill();
      ctx.fillStyle = this._paint(ctx, DARK, 0.5); ctx.beginPath(); ctx.ellipse(98, -3.5, 1.5, 1.1, 0.6, 0, TAU); ctx.fill();
      // the smile runs back under the eye and turns up at the end
      ctx.strokeStyle = this._paint(ctx, DARK, 0.62); ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(103.5, 9.5); ctx.bezierCurveTo(90, 14.5, 74, 15.5, 60, 15.5 + this.joy); ctx.quadraticCurveTo(50 - this.joy, 15.5, 46 - 2 * this.joy, 8 - 3.5 * this.joy); if (j < 0.06) ctx.stroke(); else { ctx.beginPath(); ctx.moveTo(103.5, 10); ctx.bezierCurveTo(90, 14.5, 74, 15.5, 60, 15.5); ctx.quadraticCurveTo(50, 15.5, 46, 8); ctx.stroke(); }
      this._eye(ctx, 0, 62, -12, 18.5); ctx.restore();
    }
    _body(ctx) {
      const l = this.lean, b = this.bob, br = this.reduced ? 0 : Math.sin(this.t * 1.9 + 0.8) * 1.1, path = () => { ctx.beginPath(); ctx.moveTo(30 + l, -18 + b); ctx.bezierCurveTo(14 + l, -40 + b, -12 + l, -46 - br + b, -34 + l, -36 - br + b); ctx.bezierCurveTo(-56 + l, -26 + b, -72 + l, -8 + b * 0.8, -76 + l * 0.8, 9 + b * 0.6); ctx.bezierCurveTo(-76 + l * 0.8, 22 + b * 0.6, -62 + l, 27 + b, -46 + l, 31 + b); ctx.bezierCurveTo(-20 + l, 40 + br + b, 16 + l, 38 + br + b, 32 + l, 24 + b); ctx.bezierCurveTo(44 + l, 10 + b, 42 + l, -6 + b, 30 + l, -18 + b); ctx.closePath(); };
      // a crest of soft bumps along the back
      ctx.fillStyle = this._paint(ctx, DARK, 0.2); for (let i = 0; i < 9; i++) { const u = (i + 0.6) / 9.4, v = 1 - u, x = v * v * v * 14 + 3 * v * v * u * -4 + 3 * v * u * u * -58 + u * u * u * -76, y = v * v * v * -34 + 3 * v * v * u * -52 + 3 * v * u * u * -30 + u * u * u * 5; ctx.beginPath(); ctx.arc(x + l, y + b - br * Math.sin(u * PI), 4.6 - 1.5 * Math.abs(u - 0.4), 0, TAU); ctx.fill(); }
      path(); const g = ctx.createLinearGradient(0, -44, 0, 40); ctx.fillStyle = this._paint(ctx, DARK, 0.02); ctx.fill(); ctx.strokeStyle = this._paint(ctx, DARK, 0.34); ctx.lineWidth = 1; ctx.stroke(); ctx.save(); path(); ctx.clip();
      ctx.translate(l, b); ctx.fillStyle = this._paint(ctx, WHITE, 0.34); ctx.beginPath(); ctx.moveTo(-70, 24); ctx.bezierCurveTo(-40, 20, 0, 22, 40, 8); ctx.lineTo(44, 50); ctx.lineTo(-70, 50); ctx.closePath(); ctx.fill(); // belly
      for (const [x, w, y0, y1] of [[6, 5.2, -32, 8], [-15, 6, -36, 11], [-36, 5.6, -30, 11], [-55, 4.4, -16, 9]]) { ctx.beginPath(); ctx.moveTo(x, y0); ctx.bezierCurveTo(x + w * 1.5, y0 + 10, x + w * 0.9, y1 - 14, x - 2, y1); ctx.bezierCurveTo(x - w * 1.3, y1 - 14, x - w * 1.2, y0 + 12, x, y0); ctx.closePath(); ctx.fillStyle = this._paint(ctx, WHITE, 0.36); ctx.fill(); }
      ctx.fillStyle = this._paint(ctx, DARK, 0.2); for (const [x, y, r] of [[-4, -10, 2.6], [-26, -14, 2.9], [-25, 1, 1.9], [-46, -6, 2.3], [-5, 5, 1.7], [18, -14, 2.2], [-62, 4, 1.7]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
      g.addColorStop(0, rgb(WHITE, 0.14)); g.addColorStop(0.45, rgb(WHITE, 0)); g.addColorStop(0.7, rgb(DARK, 0)); g.addColorStop(1, rgb(DARK, 0.2)); ctx.fillStyle = g; ctx.fillRect(-90, -60, 150, 110); ctx.restore();
    }
    _bug(ctx, b) {
      const s = (b.own ? 1 : smooth(b.age / 0.25)) * b.k; if (s < 0.02) return; ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.ang); ctx.scale(s, s); const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 17); g.addColorStop(0, rgb(b.c, 0.42)); g.addColorStop(1, rgb(b.c, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 17, 0, TAU); ctx.fill();
      const fl = b.stuck ? 0.4 : 0.5 + 0.5 * Math.sin(this.t * 58 + b.s * 7); for (const d of [-1, 1]) { ctx.save(); ctx.translate(d * 1.5, -3.6); ctx.rotate(d * lerp(0.35, 1.15, fl)); ctx.fillStyle = 'rgba(255,255,255,0.82)'; ctx.strokeStyle = rgb(mix(b.c, DARK, 0.3), 0.6); ctx.lineWidth = 0.7; ctx.beginPath(); ctx.ellipse(0, -5.6, 3.1, 6, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.restore(); }
      ctx.fillStyle = rgb(b.c); ctx.strokeStyle = rgb(mix(b.c, DARK, 0.45)); ctx.lineWidth = 0.9; ctx.beginPath(); ctx.ellipse(0, 0.6, 5.6, 5.2, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.fillStyle = rgb(mix(b.c, WHITE, 0.55)); ctx.beginPath(); ctx.ellipse(-1.8, -1.3, 1.7, 1.2, -0.6, 0, TAU); ctx.fill();
      ctx.fillStyle = rgb(EYE); for (const d of [-1, 1]) { ctx.beginPath(); ctx.arc(d * 1.9 - 0.4, 1, 0.95, 0, TAU); ctx.fill(); } ctx.restore();
    }
    _tongue(ctx) { // drawn in head space, from the throat over the lip and on to the tip
      const inv = p => { const x = (p[0] - OX) / K - NECK[0] - this.lean, y = (p[1] - OY) / K - NECK[1] - this.bob, c = Math.cos(-this.ha), s = Math.sin(-this.ha); return [NECK[0] + x * c - y * s, NECK[1] + x * s + y * c]; };
      const t = inv(this.tip), b = this.catch, out = !this.inside, d = Math.hypot(t[0] - LIP[0], t[1] - LIP[1]), sag = Math.min(11, d * 0.1) * lerp(0.1, 1, smooth((this.at - 0.155) / 0.09)), tr = lerp(3, 6.4, smooth(d / 26)); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const [c, k] of [[[176, 44, 88], 2], [[255, 122, 150], 0]]) { ctx.strokeStyle = ctx.fillStyle = rgb(c); ctx.lineWidth = 5.8 + k; ctx.beginPath(); ctx.moveTo(THROAT[0] - 6, THROAT[1] + 1); if (out) { ctx.quadraticCurveTo(LIP[0] - 8, LIP[1] + 1.5, LIP[0] + 1, LIP[1] + 0.5); const up = clamp((LIP[1] - t[1]) / 40, 0, 1); ctx.bezierCurveTo(LIP[0] + 7 * smooth(d / 24), LIP[1] - up * 2, lerp(LIP[0], t[0], 0.5) + 4 * up, lerp(LIP[1], t[1], 0.5) + sag, t[0], t[1]); } else ctx.lineTo(t[0], t[1]); ctx.stroke(); ctx.beginPath(); ctx.arc(t[0], t[1], tr + k / 2, 0, TAU); ctx.fill(); }
      if (b && b.stuck && !this._front()) { ctx.save(); ctx.translate(t[0], t[1]); ctx.rotate(-this.ha); ctx.scale(1 / K, 1 / K); ctx.translate(-b.x, -b.y); this._bug(ctx, b); ctx.restore(); }
    }
    _front() { const l = this._headPt(LIP); return !this.catch || !this.catch.stuck || Math.hypot(this.catch.x - l[0], this.catch.y - l[1]) > 17; } // near the mouth the bug goes under the lip
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h); const S = Math.min(w, h) / VIEW; this.hw = w / 2 / S; this.hh = h / 2 / S; ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(S, S); ctx.save(); ctx.translate(OX, OY); ctx.scale(K, K);
      const l = this.lean, b = this.bob; const by = x => 55 - x * 0.03 + Math.sin(x * 0.021 + 0.5) * 4;
      this._limb(ctx, [16 + l, 14 + b], [36 + l * 0.6, 26 + b], [44, by(44) - 7], 15, 9, 0.26); this._limb(ctx, [-50 + l, 14 + b], [-72 + l * 0.6, 28 + b], [-64, by(-64) - 7], 16, 9, 0.26);
      this._branch(ctx); this._foot(ctx, 44, by(44) - 3, 0.26, -0.05); this._foot(ctx, -64, by(-64) - 3, 0.26, 0.05);
      this._tail(ctx); this._body(ctx);
      this._limb(ctx, [-34 + l, 15 + b], [-16 + l * 0.6, 34 + b], [-34, by(-34) - 5], 21, 11, 0.09); this._foot(ctx, -34, by(-34) - 3, 0.09, 0.04); this._limb(ctx, [8 + l, 13 + b], [-6 + l * 0.6, 32 + b], [13, by(13) - 5], 19, 10.5, 0.09); this._foot(ctx, 13, by(13) - 3, 0.09, -0.03);
      this._head(ctx); ctx.restore();
      for (const g of this.bugs) if (g !== this.catch) this._bug(ctx, g);
      if (this.catch && this._front()) this._bug(ctx, this.catch);
      ctx.restore();
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, VIEW };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  class CleoChameleonElement extends HTMLElement {
    static get observedAttributes() { return ['color', 'bugs', 'menu', 'decorative']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:300px;height:300px;touch-action:manipulation;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;outline:none;border-radius:18px;cursor:pointer}:host([decorative]),:host([bugs=off]){cursor:auto}:host(:focus-visible){box-shadow:0 0 0 2px var(--cleo-focus-ring,#2F6FE4)}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas aria-hidden="true"></canvas>';
      this.canvas = this.shadowRoot.querySelector('canvas'); this.ctx = this.canvas.getContext('2d'); this.scene = new Scene({ reduced: reducedQ ? reducedQ.matches : false }); this._raf = 0; this._visible = true; this._ran = false; this._mood = 'idle'; this._frame = this._frame.bind(this);
      this._pt = e => { const b = this.getBoundingClientRect(), S = Math.min(b.width, b.height) / VIEW || 1; return [(e.clientX - b.left - b.width / 2) / S, (e.clientY - b.top - b.height / 2) / S]; };
      this._move = e => { if (!this._visible) return; const [x, y] = this._pt(e); this.scene.setPointer(x, y); this._wake(); };
      this._gone = e => { if (e.type === 'pointerleave' || e.pointerType !== 'mouse') { this.scene.clearPointer(); this._wake(); } };
      this._click = e => { if (this._quiet()) return; if (e.detail) { const [x, y] = this._pt(e); this.scene.feed(null, x, y); } else this.scene.feed(); this._sync(this.scene.update(0)); this._wake(); };
      this._key = e => { if (e.key !== 'Enter' && e.key !== ' ' || this._quiet()) return; e.preventDefault(); if (!e.repeat) this.feed(); };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this.scene.calm(); this.scene.mood = 'idle'; this._sync(); this._wake(); }; this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _quiet() { return this.hasAttribute('decorative') || this.getAttribute('bugs') === 'off'; }
    _fit() { const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return; const d = Math.min(window.devicePixelRatio || 1, 3), W = Math.round(w * d), H = Math.round(h * d); if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; } this._d = d; this._w = w; this._h = h; this._paint(); }
    _paint() { if (!this._w) return; this.ctx.setTransform(this._d, 0, 0, this._d, 0, 0); this.scene.draw(this.ctx, this._w, this._h); }
    _aria() {
      const d = this.hasAttribute('decorative'), off = this._quiet(), S = (k, v) => { if (!this.hasAttribute(k)) { this.setAttribute(k, v); (this._mine = this._mine || {})[k] = v; } }, R = k => { if (this._mine && this._mine[k] === this.getAttribute(k)) { this.removeAttribute(k); delete this._mine[k]; } };
      if (d) { R('role'); R('tabindex'); R('aria-label'); this.setAttribute('aria-hidden', 'true'); return; } this.removeAttribute('aria-hidden'); R('role'); R('tabindex'); R('aria-label'); S('role', off ? 'img' : 'button'); if (!off) S('tabindex', '0'); S('aria-label', off ? 'Cleo, a chameleon on a branch' : 'Cleo, a chameleon on a branch. Press to feed it a bug');
    }
    connectedCallback() {
      if (Object.prototype.hasOwnProperty.call(this, 'color')) { const v = this.color; delete this.color; this.color = v; } // set before the script had loaded
      this._aria(); this.addEventListener('click', this._click); this.addEventListener('keydown', this._key); window.addEventListener('pointermove', this._move, { passive: true }); window.addEventListener('pointerup', this._gone); window.addEventListener('pointercancel', this._gone); document.documentElement.addEventListener('pointerleave', this._gone); document.addEventListener('visibilitychange', this._vis); if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => { this._fit(); this._wake(); }); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._fit(); this._wake();
    }
    disconnectedCallback() {
      this._connected = false; this._stop(); this.removeEventListener('click', this._click); this.removeEventListener('keydown', this._key); window.removeEventListener('pointermove', this._move); window.removeEventListener('pointerup', this._gone); window.removeEventListener('pointercancel', this._gone); document.documentElement.removeEventListener('pointerleave', this._gone); document.removeEventListener('visibilitychange', this._vis); if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      if (this._ro) { this._ro.disconnect(); this._ro = null; } if (this._io) { this._io.disconnect(); this._io = null; } this.scene.clearPointer();
    }
    attributeChangedCallback(n, o, v) { if (o === v && n !== 'color') return; const s = this.scene; if (n === 'color') s.setColor(v, !this._ran); else if (n === 'menu') s.setMenu(v || ''); else { if (n === 'bugs') s.bugsMode = v === 'tap' || v === 'off' ? v : 'auto'; if (this.hasAttribute('decorative') && s.bugsMode === 'tap') s.bugsMode = 'off'; if (this._connected) this._aria(); } if (!this._ran) this._paint(); this._wake(); }
    get color() { return hex(this.scene.skin); } set color(c) { if (c == null) this.removeAttribute('color'); else this.setAttribute('color', c); }
    get mood() { return this.scene.mood; }
    feed(color, x, y) { this.scene.feed(color, x == null ? null : this._ux(x, 'w'), y == null ? null : this._ux(y, 'h')); this._sync(this.scene.update(0)); this._wake(); }
    _ux(v, k) { const s = Math.min(this._w || 1, this._h || 1) / VIEW; return clamp(((clamp(v, 0, 1) - 0.5) * (this['_' + k] || 1)) / s, -9999, 9999); }
    blink() { this.scene.blink(); this._wake(); }
    _sync(ev) { for (const c of ev || []) this.dispatchEvent(new CustomEvent('catch', { detail: { color: hex(c) }, bubbles: true })); if (this.scene.mood !== this._mood) { this._mood = this.scene.mood; this.dispatchEvent(new CustomEvent('moodchange', { detail: { mood: this._mood }, bubbles: true })); } }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) { this._raf = 0; this._ran = true; const dt = Math.max(0, now - this._last) / 1000; this._last = now; const ev = this.scene.update(dt); this._paint(); this._sync(ev); if (this.scene.busy && !this._raf && this._connected && this._visible && !document.hidden) this._raf = requestAnimationFrame(this._frame); }
  }
  CleoChameleonElement.Scene = Scene; root.CleoChameleon = CleoChameleonElement;
  if (!customElements.get('cleo-chameleon')) customElements.define('cleo-chameleon', CleoChameleonElement);
})(typeof window !== 'undefined' ? window : globalThis);
