/*!
 * <domino-loader> — a loading ring of dominoes: a push runs round and round, each one tips the next,
 * and behind the wave they stand back up. Give it a progress value and they fall one by one instead.
 * Real 3D boxes on one 2D canvas; every contact is worked out, so they lean on each other like real ones.
 * No dependencies, one file.
 *
 *   <script src="domino-loader.js"></script>
 *   <domino-loader style="width:160px;height:160px"></domino-loader>
 *
 * Attributes: progress="0..1" (leave it out for an endless loop), state="loading | done",
 *             colors="#FF5470,#FFB02E,#FF74A0,#7060EB" (fallen dominoes, spread around the ring), base="#FFF7E8" (standing ones),
 *             done-color="#22B573", count (dominoes, 10 to 30; default fits the size), speed="1", label, done-label (for screen readers), still (no dragging or tapping)
 * Properties: el.progress, el.state
 * Methods:    el.done(), el.restart(), el.hop()
 * Events:     "done" when the finishing dance has ended
 * Touch:      drag to turn the ring, tap to make the dominoes hop.
 * Rests completely when done, pauses off screen, honours prefers-reduced-motion (colour moves, dominoes do not).
 * The scene engine (DominoLoader.Scene) also runs in Node, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, PI = Math.PI;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const rgb = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
  const mod = (a, n) => ((a % n) + n) % n;
  const WHITE = [255, 255, 255], SHADE = [46, 24, 66];
  let probe = null;
  function parse(c, d) { // any CSS colour in the browser, hex or rgb() in Node
    if (!c) return d; let s = String(c).trim(), m;
    if (typeof document !== 'undefined' && !/^#|^rgb/i.test(s)) { probe = probe || document.createElement('canvas').getContext('2d'); if (probe) { probe.fillStyle = '#010203'; probe.fillStyle = s; if (probe.fillStyle !== '#010203') s = probe.fillStyle; } }
    if ((m = /^#([0-9a-f]{3,8})$/i.exec(s))) { let h = m[1]; if (h.length < 6) h = [...h].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
    if ((m = /^rgba?\(([^)]+)\)/i.exec(s))) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); if (v.length >= 3 && v.every(isFinite)) return v.slice(0, 3); }
    return d;
  }
  const splitColors = s => String(s).match(/[a-z-]+\([^)]*\)|[^,\s][^,]*/gi) || [];
  const DEF = { colors: [[255, 84, 112], [255, 176, 46], [255, 116, 160], [112, 96, 235]], base: [255, 247, 232], done: [34, 181, 115] };
  const RING = 40, PITCH0 = 0.62; // ring radius in drawing units, resting camera tilt
  const PIPS = [[], [[0, 0]], [[-1, -1], [1, 1]], [[-1, -1], [0, 0], [1, 1]], [[-1, -1], [1, 1], [-1, 1], [1, -1]], [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]]];

  class Scene {
    constructor(o = {}) {
      this.reduced = !!o.reduced; this.speed = o.speed || 1; this.colors = DEF.colors; this.base = DEF.base; this.doneCol = DEF.done; this.setColors(o);
      this.t = 0; this.front = 3; this.yaw = 0.35; this.yawV = 0; this.pitch = 0; this.pitchV = 0; this.held = false; this.det = 0; this.progress = null; this.shown = 0; this.state = 'loading'; this.fin = 9; this.hops = [];
      this.setCount(o.count || 22); if (o.progress != null) { this.setProgress(o.progress); this.det = 1; this.shown = this.progress; } if (o.state === 'done') this.setState('done', true);
    }
    setColors(o) { if (o.colors) { const c = (Array.isArray(o.colors) ? o.colors : splitColors(o.colors)).map(x => (Array.isArray(x) ? x : parse(x, null))).filter(Boolean); this.colors = c.length ? c : DEF.colors; } else if ('colors' in o) this.colors = DEF.colors; if ('base' in o) this.base = parse(o.base, DEF.base); if ('done' in o) this.doneCol = parse(o.done, DEF.done); }
    setCount(n) {
      n = clamp(Math.round(n) || 22, 10, 30); if (n === this.N) return; const k = this.N ? n / this.N : 1; this.N = n; this.front *= k; if (this.ref != null) this.ref *= k;
      const d = (TAU * RING) / n; this.th = d * 0.36; this.hh = d * 1.72; this.wd = d * 1.12; this.gap = (TAU * (RING - this.wd * 0.36)) / n; // neighbours are closest on the inside of the ring
      this.flat = Math.acos(this.th / this.gap); this.touch = Math.asin((this.gap - this.th) / this.hh); this.view = (RING + this.hh * 0.8) * 2 + 13;
      // the angle of a domino s steps after the push has reached it: it falls alone, then lies on the next one
      const T = (this.tab = []); this.res = 64; const M = 12 * this.res; for (let i = 0; i <= M; i++) { const s = i / this.res; T.push(s < 1 ? this.touch * (0.42 * s + 0.58 * s * s) : this._lean(T[i - this.res])); }
      this.rest = Math.round(n * 0.44); this.rise = Math.max(4.2, n * 0.24);
      if (!this.a || this.a.length !== n) { this.a = new Array(n).fill(0); this.hopY = new Array(n).fill(0); this.gr = new Array(n).fill(this.state === 'done' ? 1 : 0); this.tint = new Array(n).fill(0); this.from = this.leave = null; } this.pips = Array.from({ length: n }, (_, i) => [(i * 5 + 1) % 7, (i * 3 + 4) % 7].map(v => v || 6));
    }
    _lean(b) { return b + Math.asin(clamp((this.gap * Math.cos(b) - this.th) / this.hh, 0, 1)); } // resting on a neighbour that is at angle b
    _fall(s) { if (s <= 0) return 0; const f = s * this.res, i = Math.floor(f), T = this.tab; return i + 1 >= T.length ? T[T.length - 1] : lerp(T[i], T[i + 1], f - i); }
    _up(u) { if (u <= 0) return 0; if (u >= 1) return 1; return u < 0.42 ? smooth(u / 0.42) : 1 + Math.sin(((u - 0.42) / 0.58) * TAU * 1.25) * 0.085 * (1 - (u - 0.42) / 0.58); } // back on its feet, with a little wobble
    setProgress(p) { if ((p == null || !isFinite(p)) !== (this.progress == null)) this.ref = this.front; if (p == null || !isFinite(p)) { this.progress = null; return; } this.progress = clamp(+p, 0, 1); }
    setState(s, jump) {
      if (s === this.state && !jump) return; const was = this.state; this.state = s === 'done' ? 'done' : 'loading';
      if (this.state === 'done') { this.fin = jump ? 99 : 0; if (this.progress != null) this.front = this.shown * this.N; this.lag = this.progress != null && this.shown > 0.97 ? 0.004 : 0.018; // a closed ring lies on itself, so it gets up together
        this.from = this.a.slice(); if (jump) { this.a.fill(0); this.gr.fill(1); } this.leave = !jump && this.hopY.some(y => y > 0) ? { a: this.a.slice(), y: this.hopY.slice(), c: this.tint.slice(), t: 0 } : null; }
      else if (was === 'done') { this.front = this.progress == null ? -0.6 : 0; this.shown = 0; this.det = this.progress == null ? 0 : 1; this.fin = 9; this.leave = { a: this.a.slice(), y: this.hopY.slice(), c: this.tint.slice(), t: 0 }; this.hops = []; }
    }
    hop(i) { if (this.reduced) return; if (this.hops.length > 3) return; this.hops.push({ i: i == null ? 0 : i, t: 0 }); }
    grab() { this.held = true; this.yawV = 0; }
    turn(dx, dy, dt) { const k = 0.021; this.yaw += dx * k; this.pitch = clamp(this.pitch + dy * 0.012, -0.3, 0.55); if (dt > 0) this.yawV = lerp(this.yawV, clamp((dx * k) / dt, -9, 9), 0.4); }
    release() { this.held = false; }
    get busy() { return this.held || this.state === 'loading' && !(this.progress != null && this.det > 0.999 && Math.abs(this.shown - this._goal()) < 1e-4 && !this.leave && this.gr.every(g => g < 0.004) && (this.reduced || Math.abs(this.drift || 0) < 1e-3)) || this.fin < 2.9 || this.hops.length > 0 || Math.abs(this.yawV) > 0.004 || Math.abs(this.pitch) > 0.002 || this.fading; }
    _goal() { return this.progress >= 1 ? 1 : Math.min(this.N - 1, Math.round(this.progress * this.N)) / this.N; } // whole dominoes, so none is left hanging in mid-air
    update(dt) {
      dt = clamp(dt || 0, 0, 0.1); const N = this.N, red = this.reduced, ap = (c, t, r) => c + (t - c) * (1 - Math.exp(-r * dt)), loading = this.state === 'loading', det = this.progress != null; this.t += dt; const before = this.fin; this.fin += dt;
      this.det = clamp(this.det + (det ? 1 : -1) * dt / 0.7, 0, 1); if (det) { const g = this._goal(), s = ap(this.shown, g, 5) - this.shown, most = 1.15 * dt; this.shown = Math.abs(this.shown - g) < 1e-4 ? g : this.shown + clamp(s, this.shown > 1 - 1.5 / N ? -most * 0.3 : -most * 1.3, most); } // however far the value jumps, they topple one after another
      const roll = loading && !(det && this.det >= 1); if (roll) this.front += dt * this.speed * N * (red ? 0.22 : 0.5); if (this.front > 4 * N) this.front -= 2 * N;
      this.drift = ap(this.drift || 0, loading && !det && !red ? 0.16 : 0, 2); if (!this.held) { this.yaw += (this.yawV + this.drift) * dt; this.yawV = ap(this.yawV, 0, 2.4); if (Math.abs(this.yawV) < 0.004) this.yawV = 0; this.pitchV += (-60 * this.pitch - 13 * this.pitchV) * dt; this.pitch += this.pitchV * dt; if (Math.abs(this.pitch) < 0.002 && Math.abs(this.pitchV) < 0.01) this.pitch = this.pitchV = 0; } else this.pitchV = 0;
      for (const h of this.hops) h.t += dt; this.hops = this.hops.filter(h => h.t < 0.045 * N / 2 + 0.6);
      const pr = this.pr = this.pr || []; for (let i = N - 1; i >= 0; i--) { const u = this.shown * N - i; pr[i] = u <= 0 ? 0 : i === N - 1 ? this.flat * smooth(u) : u < 1 ? this._fall(u) : this._lean(pr[i + 1]); } // each one leans on the next, up to the last, which closes the ring
      const L = this.leave; if (L && (L.t += dt) > 0.4) this.leave = null; let fading = false;
      for (let i = 0; i < N; i++) {
        const wave = this._wave(i), e = smooth(this.det * 1.6 - 0.6 * (mod(i - (this.ref == null ? this.front : this.ref), N) / N)); let a = 0, c = 0;
        if (loading) { a = lerp(wave, pr[i], e); } else { const u = (this.fin - this.lag * mod(i - this.front, N)) / 0.5; a = (this.from ? this.from[i] || 0 : 0) * (1 - this._up(u)); }
        c = smooth(Math.max(0, a) / (this.flat * 0.8)); if (red) { c = loading ? lerp(Math.pow(0.5 + 0.5 * Math.cos((mod(i - this.front, N) / N) * TAU), 3), clamp(this.shown * N - i, 0, 1), e) : 0; c = ap(this.tint[i], c, 8); if (Math.abs(c - this.tint[i]) > 0.002) fading = true; a = 0; }
        const want = !loading && this.fin > 0.5 + 0.036 * mod(i - this.front, N) ? 1 : 0; this.gr[i] = Math.abs(this.gr[i] - want) < 0.004 ? want : ap(this.gr[i], want, loading ? 13 : 9); if (this.gr[i] !== (loading ? 0 : 1)) fading = true; let y = 0;
        for (const h of this.hops) { const k = Math.abs(mod(i - h.i + N / 2, N) - N / 2), u = (h.t - k * 0.045) / 0.42; if (u > 0 && u < 1) y = Math.max(y, 4 * u * (1 - u) * this.hh * 0.42 * (1 - k / (N * 0.75))); }
        if (!loading && !red && this.fin < 3) { const u = mod(0, 1) + (this.fin - 0.62 - 0.036 * mod(i - this.front, N)) / 0.46; for (const [o, m] of [[0, 1], [1.02, 0.34]]) { const w = u - o; if (w > 0 && w < 1) y += 4 * w * (1 - w) * this.hh * 0.62 * m; } }
        if (L) { const k = smooth(L.t / 0.38); a = lerp(L.a[i], a, k); y = lerp(L.y[i], y, k); c = lerp(L.c[i], c, k); }
        this.a[i] = a; this.tint[i] = c; this.hopY[i] = y;
      }
      this.fading = fading;
      return before < 2.4 && this.fin >= 2.4 && !loading;
    }
    _wave(i) { const s = mod(this.front - i, this.N); if (this.front < this.N && this.front - i < 0) return 0; const L = this.rest; return s < L ? this._fall(s) : this._fall(Math.min(s, 11)) * (1 - this._up((s - L) / this.rise)); }
    // ---- drawing ----
    _cam(w, h) {
      const P = PITCH0 + this.pitch, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(P), sp = Math.sin(P), S = Math.min(w, h) / this.view, D = 260, oy = this.hh * 0.42;
      const eye = [sy * cp * D, sp * D + oy, cy * cp * D]; // where the camera stands
      return { S, eye, pt: (x, y, z) => { const X = x * cy - z * sy, Z = x * sy + z * cy, Y = (y - oy) * cp - Z * sp, d = Z * cp + (y - oy) * sp, k = D / (D - d); return [w / 2 + X * k * S, h / 2 - Y * k * S, d]; } };
    }
    _box(i) { // axes and corners of domino i: it turns about its front bottom edge
      const f = (i / this.N) * TAU, a = this.a[i], cf = Math.cos(f), sf = Math.sin(f), T = [-sf, 0, cf], Rv = [cf, 0, sf], sa = Math.sin(a), ca = Math.cos(a), t = this.th, h = this.hh, w = this.wd / 2, lift = this.hopY[i];
      const fwd = a >= 0, up = [T[0] * sa, ca, T[2] * sa], back = [-T[0] * ca, sa, -T[2] * ca], px = cf * RING + T[0] * t * 0.5 * (fwd ? 1 : -1), pz = sf * RING + T[2] * t * 0.5 * (fwd ? 1 : -1), o = fwd ? 0 : -t; // leaning back, it turns about the other edge
      const C = []; for (const r of [-w, w]) for (const b of [0, t]) for (const u of [0, h]) C.push([px + Rv[0] * r + back[0] * (b + o) + up[0] * u, lift + back[1] * (b + o) + up[1] * u, pz + Rv[2] * r + back[2] * (b + o) + up[2] * u]);
      return { i, C, ax: [Rv, back, up], mid: [0, 1, 2].map(k => (C[0][k] + C[7][k]) / 2) };
    }
    _infront(A, B, eye) { // which of two boxes hides the other: look for a plane between them
      let best = -1e9, res = 0; const dot = (p, n) => p[0] * n[0] + p[1] * n[1] + p[2] * n[2];
      for (const n of [...A.ax, ...B.ax]) { let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (const c of A.C) { const v = dot(c, n); a0 = Math.min(a0, v); a1 = Math.max(a1, v); } for (const c of B.C) { const v = dot(c, n); b0 = Math.min(b0, v); b1 = Math.max(b1, v); } const e = dot(eye, n); if (b0 - a1 > best) { best = b0 - a1; res = e > (b0 + a1) / 2 ? 1 : -1; } if (a0 - b1 > best) { best = a0 - b1; res = e > (a0 + b1) / 2 ? -1 : 1; } }
      return res; // 1: B is in front
    }
    _order(bx, eye) {
      const n = bx.length, depth = bx.map(b => Math.hypot(b.mid[0] - eye[0], b.mid[1] - eye[1], b.mid[2] - eye[2])), behind = bx.map(() => []); // behind[k]: boxes to paint before k
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const A = bx[i].bb, B = bx[j].bb; if (A[0] > B[2] || B[0] > A[2] || A[1] > B[3] || B[1] > A[3]) continue; if (this._infront(bx[i], bx[j], eye) > 0) behind[j].push(i); else behind[i].push(j); }
      const out = [], mark = new Array(n).fill(0), far = bx.map((_, i) => i).sort((a, b) => depth[b] - depth[a]), visit = k => { if (mark[k]) return; mark[k] = 1; behind[k].sort((a, b) => depth[b] - depth[a]).forEach(visit); out.push(k); }; far.forEach(visit); const pos = []; out.forEach((k, i) => { pos[k] = i; }); this._cut = []; for (let k = 0; k < n; k++) if (behind[k].some(j => pos[j] > pos[k])) this._cut.push([k, bx.map((_, j) => j).filter(j => behind[j].includes(k))]); return out; // a closed ring has no last domino: those cut short are finished in draw()
    }
    _ringColor(i) { const c = this.colors, u = (i / this.N) * c.length, k = Math.floor(u); return mix(c[k % c.length], c[(k + 1) % c.length], smooth(u - k)); }
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h); const cam = this._cam(w, h), N = this.N, px = cam.S; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const bx = Array.from({ length: N }, (_, i) => { const b = this._box(i); b.P = b.C.map(c => cam.pt(c[0], c[1], c[2])); const xs = b.P.map(p => p[0]), ys = b.P.map(p => p[1]); b.bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; return b; });
      // one soft shadow for the whole ring: all outlines go in one path, so overlaps do not get darker
      const cyaw = Math.cos(this.yaw), syaw = Math.sin(this.yaw), lx = 0.4 * cyaw + 0.34 * syaw, lz = -0.4 * syaw + 0.34 * cyaw;
      for (const [k, a] of [[1, 0.075], [0.55, 0.1]]) { ctx.beginPath(); for (const b of bx) { const q = b.C.map(c => { const g = cam.pt(c[0] + lx * c[1] * k, 0, c[2] + lz * c[1] * k); return [g[0], g[1]]; }); const H = hull(q); H.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); } ctx.fillStyle = rgb([38, 20, 60], a); ctx.fill(); }
      const eye = cam.eye, fine = px * this.wd > 11, L = [-0.42 * cyaw + 0.32 * syaw, 0.78, 0.42 * syaw + 0.32 * cyaw], F = [[0, 2, 3, 1, 0, -1], [4, 5, 7, 6, 0, 1], [0, 1, 5, 4, 1, -1], [2, 6, 7, 3, 1, 1], [0, 4, 6, 2, 2, -1], [1, 3, 7, 5, 2, 1]];
      const paint = k => {
        const b = bx[k], i = b.i, lit = this.tint[i] || 0; const gr = this.gr[i], on = Math.max(lit, gr); let col = mix(mix(this.base, this._ringColor(i), lit), this.doneCol, gr);
        for (const [p, q, r, s, ax, sg] of F) {
          const n = b.ax[ax].map(v => v * sg), c = b.C[p], vis = (eye[0] - c[0]) * n[0] + (eye[1] - c[1]) * n[1] + (eye[2] - c[2]) * n[2]; if (vis <= 0) continue;
          const li = clamp(n[0] * L[0] + n[1] * L[1] + n[2] * L[2], -0.4, 1), fc = li > 0.42 ? mix(col, WHITE, (li - 0.42) * 0.42) : mix(col, SHADE, (0.42 - li) * 0.44), A = b.P[p], B = b.P[q], C = b.P[r], D = b.P[s];
          ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.lineTo(C[0], C[1]); ctx.lineTo(D[0], D[1]); ctx.closePath(); ctx.fillStyle = rgb(fc); ctx.fill(); ctx.strokeStyle = rgb(mix(fc, SHADE, 0.2)); ctx.lineWidth = Math.max(0.5, 0.55 * px); ctx.stroke();
          if (ax === 1 && fine) { // the face with the pips: drawn flat, then laid onto the domino
            const o = sg < 0 ? [b.P[0], b.P[4], b.P[1]] : [b.P[6], b.P[2], b.P[7]], ux = (o[1][0] - o[0][0]) / this.wd, uy = (o[1][1] - o[0][1]) / this.wd, vx = (o[2][0] - o[0][0]) / this.hh, vy = (o[2][1] - o[0][1]) / this.hh;
            ctx.save(); ctx.transform(ux, uy, vx, vy, o[0][0], o[0][1]); const W = this.wd, H = this.hh, g = W * 0.235, r0 = W * 0.088; ctx.fillStyle = rgb(on < 0.5 ? mix(fc, SHADE, 0.78 * (1 - on * 2)) : mix(fc, WHITE, 0.92 * (on * 2 - 1))); // dark pips on ivory, white ones on a colour
            for (const hf of [0, 1]) for (const [x, y] of PIPS[this.pips[i][hf]]) { ctx.beginPath(); ctx.arc(W / 2 + x * g, H * (0.26 + 0.48 * hf) + y * g, r0, 0, TAU); ctx.fill(); } ctx.fillRect(W * 0.2, H / 2 - H * 0.012, W * 0.6, H * 0.024); ctx.restore();
          }
        }
      };
      this._order(bx, eye).forEach(paint);
      for (const [k, front] of this._cut) { ctx.save(); for (const j of front) { ctx.beginPath(); ctx.rect(0, 0, w, h); hull(bx[j].P.map(p => [p[0], p[1]])).forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.clip('evenodd'); } paint(k); ctx.restore(); }
      this._hit = bx.map(b => [(b.bb[0] + b.bb[2]) / 2, (b.bb[1] + b.bb[3]) / 2]);
    }
    nearest(x, y) { let k = 0, d = 1e9; (this._hit || []).forEach((p, i) => { const q = Math.hypot(p[0] - x, p[1] - y); if (q < d) { d = q; k = i; } }); return k; }
  }
  function hull(p) { p = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const c = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = q => { const s = []; for (const v of q) { while (s.length > 1 && c(s[s.length - 2], s[s.length - 1], v) <= 0) s.pop(); s.push(v); } s.pop(); return s; }; return half(p).concat(half(p.reverse())); }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  class DominoLoaderElement extends HTMLElement {
    static get observedAttributes() { return ['progress', 'state', 'colors', 'base', 'done-color', 'count', 'speed', 'label', 'done-label', 'still']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:160px;height:160px;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;cursor:grab;vertical-align:middle}:host([still]){cursor:auto;touch-action:auto}:host(.held){cursor:grabbing}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas aria-hidden="true"></canvas>';
      this.canvas = this.shadowRoot.querySelector('canvas'); this.ctx = this.canvas.getContext('2d'); this.scene = new Scene({ reduced: reducedQ ? reducedQ.matches : false }); this._raf = 0; this._visible = true; this._ran = false; this._frame = this._frame.bind(this);
      const pt = e => { const b = this.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
      this._down = e => { if (e.button > 0 || e.isPrimary === false || this.hasAttribute('still')) return; const [x, y] = pt(e); this._p = { id: e.pointerId, x, y, sx: x, sy: y, t: performance.now(), drag: false }; try { this.setPointerCapture(e.pointerId); } catch (_) { /* synthetic event */ } };
      this._move = e => {
        const p = this._p; if (!p || e.pointerId !== p.id) return; if (e.pointerType === 'mouse' && !(e.buttons & 1)) { this._up({ type: 'pointercancel', pointerId: e.pointerId }); return; } const [x, y] = pt(e), now = performance.now(); if (!p.drag) { if (Math.hypot(x - p.sx, y - p.sy) < 6) return; p.drag = true; p.x = x; p.y = y; p.t = now; this.scene.grab(); this.classList.add('held'); }
        const k = this.scene.view / (Math.min(this._w, this._h) || 160); this.scene.turn((x - p.x) * k, e.pointerType === 'mouse' ? (y - p.y) * k : 0, (now - p.t) / 1000); p.x = x; p.y = y; p.t = now; this._wake();
      };
      this._up = e => { const p = this._p; if (!p || e.pointerId !== p.id) return; this._p = null; if (p.drag) { if (e.type !== 'pointerup' || performance.now() - p.t > 90) this.scene.yawV = 0; this._drop(); } else if (e.type === 'pointerup') this.hop(this.scene.nearest(p.x, p.y)); };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); }; this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _drop() { this.scene.release(); this.classList.remove('held'); this._wake(); }
    _aria() {
      const S = (k, v) => { if (this.getAttribute(k) !== v) this.setAttribute(k, v); }, s = this.scene; S('role', 'progressbar'); const own = this.getAttribute('aria-label'); if (own == null || own === this._al) S('aria-label', (this._al = s.state === 'done' ? this.getAttribute('done-label') || 'Done' : this.getAttribute('label') || 'Loading'));
      const v = s.state === 'done' ? 1 : s.progress; if (v == null) { for (const k of ['aria-valuenow', 'aria-valuemin', 'aria-valuemax']) this.removeAttribute(k); } else { S('aria-valuemin', '0'); S('aria-valuemax', '100'); S('aria-valuenow', String(Math.round(v * 100))); }
    }
    _fit() {
      const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return; const d = Math.min(window.devicePixelRatio || 1, 3), W = Math.round(w * d), H = Math.round(h * d); if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; } this._d = d; this._w = w; this._h = h;
      const m = Math.min(w, h), c = parseInt(this.getAttribute('count'), 10); this.scene.setCount(c || (m < 56 ? 12 : m < 110 ? 16 : 22)); this.scene.update(0); this._paint();
    }
    _paint() { if (!this._w) return; this.ctx.setTransform(this._d, 0, 0, this._d, 0, 0); this.scene.draw(this.ctx, this._w, this._h); }
    connectedCallback() {
      for (const k of ['progress', 'state']) if (Object.prototype.hasOwnProperty.call(this, k)) { const v = this[k]; delete this[k]; this[k] = v; } // set before the script had loaded
      this.addEventListener('pointerdown', this._down); this.addEventListener('pointermove', this._move); this.addEventListener('pointerup', this._up); this.addEventListener('pointercancel', this._up); this.addEventListener('lostpointercapture', this._up);
      document.addEventListener('visibilitychange', this._vis); if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => { this._fit(); this._wake(); }); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._aria(); this._fit(); this._wake();
    }
    disconnectedCallback() {
      this._connected = false; this._stop(); this._p = null; this.scene.release(); this.classList.remove('held'); this.removeEventListener('pointerdown', this._down); this.removeEventListener('pointermove', this._move); this.removeEventListener('pointerup', this._up); this.removeEventListener('pointercancel', this._up); this.removeEventListener('lostpointercapture', this._up);
      document.removeEventListener('visibilitychange', this._vis); if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm); if (this._ro) { this._ro.disconnect(); this._ro = null; } if (this._io) { this._io.disconnect(); this._io = null; }
    }
    attributeChangedCallback(n, o, v) {
      if (o === v) return; const s = this.scene, early = !this._ran;
      if (n === 'progress') { s.setProgress(v == null || v === '' ? null : parseFloat(v) / (/%\s*$/.test(v) ? 100 : 1)); if (early && s.progress != null) { s.det = 1; s.shown = s.progress; } } else if (n === 'state') s.setState(v === 'done' ? 'done' : 'loading', early && v === 'done');
      else if (n === 'colors') s.setColors({ colors: v }); else if (n === 'base') s.setColors({ base: v }); else if (n === 'done-color') s.setColors({ done: v }); else if (n === 'speed') s.speed = clamp(parseFloat(v) || 1, 0.1, 4); else if (n === 'count') this._fit();
      if (early) { s.update(0); this._paint(); } if (this._connected) this._aria(); this._wake();
    }
    get progress() { return this.scene.progress; } set progress(p) { if (p == null) this.removeAttribute('progress'); else this.setAttribute('progress', String(p)); }
    get state() { return this.scene.state; } set state(s) { this.setAttribute('state', s === 'done' ? 'done' : 'loading'); }
    done() { this.state = 'done'; } restart() { if (this.progress != null) this.progress = 0; this.state = 'loading'; }
    hop(i) { this.scene.hop(i); this._wake(); }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) { this._raf = 0; this._ran = true; const dt = Math.max(0, now - this._last) / 1000; this._last = now; const end = this.scene.update(dt); this._paint(); if (end) this.dispatchEvent(new CustomEvent('done', { bubbles: true })); if (this.scene.busy && !this._raf && this._connected && this._visible && !document.hidden) this._raf = requestAnimationFrame(this._frame); }
  }
  DominoLoaderElement.Scene = Scene; root.DominoLoader = DominoLoaderElement;
  if (!customElements.get('domino-loader')) customElements.define('domino-loader', DominoLoaderElement);
})(typeof window !== 'undefined' ? window : globalThis);
