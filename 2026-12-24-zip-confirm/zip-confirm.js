/*!
 * <zip-confirm> — slide to confirm, as a jacket zipper. Pull it across and the teeth part, the cloth peels back
 * and the bright lining underneath says it is done. Let go halfway and it zips itself shut again.
 * One canvas with spring physics. No dependencies, one file.
 *
 *   <script src="zip-confirm.js"></script>
 *   <zip-confirm label="Slide to pay" done-label="Paid" style="width:320px;height:88px"></zip-confirm>
 *   <script>
 *     // optional: keep it on "One moment…" until your app answers (resolves = done, rejects = zips shut again)
 *     document.querySelector('zip-confirm').addEventListener('confirm', e => e.detail.wait(pay()));
 *   </script>
 *
 * States (el.state, read only): idle, confirming, done, error
 * Attributes: label, busy-label, done-label, error-label, fabric, lining, metal (any CSS colour),
 *             reset-after="3000" (ms until a finished one closes again; default 0 = stays open), hint="off", disabled
 * Methods:    el.confirm() (unzips by itself), el.done(), el.fail(), el.reset()
 *             el.disabled
 * Events:     "confirm" when it is fully open: call detail.wait(promise) at once, or preventDefault() and answer later with done() or fail(); "statechange" (detail.state)
 * CSS:        --zip-focus-ring; the font is inherited
 * The scene engine (ZipConfirm.Scene) also runs in Node, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, PI = Math.PI;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t);
  const rgb = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
  const lum = c => { const f = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const WHITE = [255, 255, 255], BLACK = [0, 0, 0];
  let probe = null;
  function parse(c, d) { // any CSS colour in the browser, hex or rgb() in Node
    if (!c) return d; let s = String(c).trim(), m;
    if (typeof document !== 'undefined' && !/^#|^rgb/i.test(s)) { probe = probe || document.createElement('canvas').getContext('2d'); if (probe) { probe.fillStyle = '#010203'; probe.fillStyle = s; if (probe.fillStyle !== '#010203') s = probe.fillStyle; } }
    if ((m = /^#([0-9a-f]{3,8})$/i.exec(s))) { let h = m[1]; if (h.length < 6) h = [...h].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
    if ((m = /^rgba?\(([^)]+)\)/i.exec(s))) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); if (v.length >= 3 && v.every(isFinite)) return v.slice(0, 3); }
    return d;
  }
  const ratio = (a, b) => { const x = lum(a) + 0.05, y = lum(b) + 0.05; return x > y ? x / y : y / x; };
  function ink(bg, dark, light, shades = [mix(bg, WHITE, 0.04), mix(bg, BLACK, 0.04)]) { // readable on any cloth: the better of the two, or plain black or white where that is still too weak
    const low = c => Math.min(...shades.map(s => ratio(s, c))), d = low(BLACK) >= low(WHITE), soft = d ? dark : light; return low(soft) >= 4.6 ? soft : d ? BLACK : WHITE;
  }

  const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const pieces = s => (seg ? Array.from(seg.segment(s), g => g.segment) : [...s]); // letters as people see them, accents and emoji included

  const STATES = ['idle', 'confirming', 'done', 'error'];
  const COLORS = { fabric: [72, 82, 58], lining: [243, 116, 43], metal: [232, 205, 146] };
  // drawing units: the pill is 72 tall in an 88-tall picture; the zip runs a little above the middle, the label sits under it
  const VH = 88, H = 72, R = 24, Z = -8, MINW = 260, PITCH = 6.6, GU = 21.5, GL = 34, FS = 16.5, INSET = 27;

  class Scene {
    constructor(o = {}) {
      this.reduced = !!o.reduced; this.colors = {}; this.setColors(o); this.font = o.font || 'Inter, system-ui, sans-serif'; this.hint = o.hint !== false;
      this.labels = Object.assign({ idle: 'Slide to confirm', confirming: 'One moment…', done: 'Confirmed', error: 'Try again' }, o.labels); this._m = {};
      this.W = 300; this.t = 0; this.state = 'idle'; this.since = 9; this.quiet = 0;
      this.x = 0; this.v = 0; this.to = 0; this.held = false; this.grab = 0; this.px = 0; this.py = 0; // slider travel, 0..span
      this.a = 0; this.av = 0; this.hover = 0; this.hoverT = 0; this.nudge = 0; this.nudgeV = 0; this.flut = 0; this.flutV = 0; this.shake = 0; this.shakeV = 0;
      this.glint = 9; this.tick = 0; this.lab = { confirming: 0, done: 0 }; this.err = 0; this.lift = 0; this.auto = 0; this.arrived = false;
    }
    setColors(o) { for (const k in COLORS) if (k in o) this.colors[k] = parse(o[k], COLORS[k]); else if (!this.colors[k]) this.colors[k] = COLORS[k]; }
    setLabels(l) { Object.assign(this.labels, l); this._m = {}; }
    get span() { return this.W - INSET * 2 + 6; }
    get p() { return this.x / this.span; }
    resize(W) { W = Math.max(MINW, W); if (W === this.W) return; const p = this.p, q = this.to / this.span; this.W = W; this.x = p * this.span; this.to = q * this.span; }
    get _x0() { return -this.W / 2 + INSET; }
    get sx() { return this._x0 + this.x + this.nudge; }
    hits(x, y) { return Math.abs(y) < H / 2 + 6 && Math.abs(x - this.sx) < 28; }
    inside(x, y) { return Math.abs(x) < this.W / 2 && Math.abs(y) < H / 2; }
    get open() { return this.state === 'confirming' || this.state === 'done'; }
    setHover(on) { this.hoverT = on ? 1 : 0; }
    take(x, y) { if (this.open || !this.hits(x, y)) return false; this.held = true; this.auto = 0; this.arrived = this.x > this.span * 0.95; this.grab = x - this._x0 - this.x; this.px = x; this.py = y; this.quiet = 0; return true; }
    move(x, y) { if (!this.held) return; this.px = x; this.py = y; this.quiet = 0; }
    // let go: far enough, or a good flick, and it runs to the end by itself
    drop() { if (!this.held) return; this.held = false; const f = (this.px - this._x0 - this.grab) / this.span, go = !this.arrived && this.v > -60 && (f > 0.82 || (f > 0.5 && this.v > 420)); // judged by the finger; pulling back never counts
      this.auto = go ? 1 : -1; this.to = go ? this.span : 0; this.quiet = 0; }
    cancel() { if (!this.held) return; this.held = false; this.auto = -1; this.to = 0; }
    abort() { this.cancel(); if (this.auto > 0 && !this.open) { this.auto = -1; this.to = 0; } } // also stops one that is on its way by itself
    tug() { this.quiet = 0; if (!this.reduced && !this.held && !this.open && this.x < 1) { this.nudgeV += 130; this.av += 9; } } // "it is this bit you pull"
    unzip() { if (this.open || this.held) return false; this.arrived = false; this.auto = 1; this.to = this.span; this.quiet = 0; if (this.reduced) this.x = this.span; return true; }
    setState(s, jump) {
      if (!STATES.includes(s)) return; const was = this.state, wasOpen = this.open; this.state = s; this.quiet = 0; if (s !== was) this.since = 0; this.held = false; this.arrived = this.open || this.x > this.span * 0.95; this.bump = false; if (this.p > 0.5) this.err = +(s === 'error'); // the label is folded away now, so it can change unseen
      if (this.open) { this.to = this.span; this.auto = 1; if (s === 'done' && was !== 'done') { this.glint = 0; this.tick = 0; if (!this.reduced) this.flutV += 60; } }
      else { this.to = 0; this.auto = -1; if (s === 'error' && !jump && !this.reduced) this.bump = true; }
      if (jump || (this.reduced && wasOpen !== this.open)) this.settle();
    }
    settle() { this.x = this.to; this.v = this.nudge = this.nudgeV = this.flut = this.flutV = this.shake = this.shakeV = this.a = this.av = 0; this.auto = 0; this.bump = false; if (this.to === 0) this.arrived = false; this.tick = this.state === 'done' ? 1 : 0; this.glint = 9; this.since = 9; this.lab.done = +(this.state === 'done'); this.lab.confirming = +(this.state === 'confirming'); this.err = +(this.state === 'error'); }
    // returns true in the step in which the slider reaches the end
    update(dt) {
      dt = clamp(dt || 0, 0, 0.1); let left = dt, hit = false; const red = this.reduced;
      while (left > 1e-6) {
        const q = Math.min(left, 1 / 240); left -= q; this.t += q; this.since += q; this.quiet += q; const ap = (c, t, r) => c + (t - c) * (1 - Math.exp(-r * q)), S = this.span, v0 = this.v;
        if (this.held) {
          let g = this.px - this._x0 - this.grab; if (g < 0) g = -7 * (1 - Math.exp(g / 40)); if (g > S) g = S;
          if (red) { this.v = 0; this.x = Math.max(0, g); } else { this.v += (1500 * (g - this.x) - 70 * this.v) * q; this.x += this.v * q; } // a little drag from the teeth
        } else if (this.auto || Math.abs(this.x - this.to) > 0.01 || Math.abs(this.v) > 0.5) {
          if (red) { this.x = this.to; this.v = 0; } else {
            const d = this.to - this.x, top = 980, want = clamp(d * 9, -top, top); this.v = ap(this.v, want, this.auto < 0 ? 13 : 16); this.x += this.v * q;
            if (Math.abs(d) < 0.25 && Math.abs(this.v) < 20) { this.x = this.to; this.v = 0; this.auto = 0; }
          }
          if (this.bump && this.to === 0 && this.x < 6) { this.bump = false; this.shakeV += 150; this.av -= 8; }
        }
        if (this.x > S) { this.x = S; if (this.v > 0) { this.flutV += this.v * 0.05; this.v = 0; } }
        if (!this.arrived && !this.open && this.x > S * 0.992) { this.arrived = true; hit = true; this.held = false; this.auto = 0; this.to = S; if (!red) this.flutV += 46; }
        if (this.x < S * 0.95 && !this.open) this.arrived = false;
        this.hover = ap(this.hover, this.hoverT && !this.open ? 1 : 0, 12); this.lift = ap(this.lift, this.held ? 1 : 0, 16);
        if (!red) {
          // the pull tab: hangs down, swings with every start and stop, and points where it is being pulled
          const acc = (this.v - v0) / q, sp = clamp(this.v / 260, -1, 1); let goal = 1.45 * smooth(Math.abs(sp)) * Math.sign(sp) * (this.held ? 0.4 : 1) + 0.42 * this.hover * (1 - this.lift);
          if (this.held) { const dx = this.px - this.sx, dy = Math.max(6, this.py - Z); goal = clamp(Math.max(goal, Math.atan2(Math.max(dx, 0) + 12 + 16 * smooth(this.p * 6), dy * 0.6)), -1.6, 1.5); }
          const loose = this.held ? 0 : 1; this.av += ((loose ? 95 : 260) * (goal - this.a) - (loose ? 5.2 : 20) * this.av - clamp(acc * 0.02, -62, 62) * loose) * q; this.a += this.av * q; if (Math.abs(this.a) > 1.7) { this.a = 1.7 * Math.sign(this.a); this.av *= -0.25; }
          this.nudgeV += (-170 * this.nudge - 13 * this.nudgeV) * q; this.nudge += this.nudgeV * q; if (this.nudge + this.x < -6) { this.nudge = -6 - this.x; this.nudgeV = 0; }
          this.flutV += (-420 * this.flut - 11 * this.flutV) * q; this.flut += this.flutV * q; this.shakeV += (-900 * this.shake - 13 * this.shakeV) * q; this.shake += this.shakeV * q;
          if (this.hint && !this.open && !this.held && this.x < 0.5 && !this.hoverT && this.quiet > 4.2) { this.nudgeV += 150; this.av += 7; this.quiet = 0; }
        }
        for (const k of ['confirming', 'done']) this.lab[k] = ap(this.lab[k], this.state === k ? 1 : 0, this.state === k ? 9 : 14);
        if (this.state === 'done') this.tick = Math.min(1, this.tick + q / (red ? 0.01 : 0.42)); else this.tick = ap(this.tick, 0, 12);
        this.err = ap(this.err, this.state === 'error' ? 1 : 0, 9); this.glint += q;
      }
      return hit;
    }
    get wait() { return this.hint && !this.reduced && !this.open && !this.hoverT ? Math.max(0, 4.25 - this.quiet) : 0; } // seconds of rest before the next hint
    get busy() {
      const n = (a, b, e = 0.004) => Math.abs(a - b) > e, still = (x, v) => Math.abs(x) < 0.03 && Math.abs(v) < 0.6;
      return this.held || this.auto !== 0 || this.state === 'confirming' && !this.reduced || n(this.x, this.to, 0.02) || this.glint < 1.4 || n(this.hover, this.hoverT && !this.open ? 1 : 0) || this.lift > 0.004 || n(this.err, +(this.state === 'error')) || n(this.lab.done, +(this.state === 'done')) || this.lab.confirming > 0.004 || n(this.tick, +(this.state === 'done')) ||
        !still(this.nudge, this.nudgeV) || !still(this.flut * 10, this.flutV) || !still(this.shake, this.shakeV) || Math.abs(this.a - 0.42 * this.hover) > 0.004 || Math.abs(this.av) > 0.03;
    }
    // how far the cloth has parted at x (0 = zipped, 1 = fully open), and its slope
    _gap(x) {
      const u = this.sx - 4 - x; if (u <= 0) return 0; const L = 25 + Math.min(20, Math.abs(this.v) * 0.028), g = 1 - Math.exp(-u / L);
      return g + this.flut * 0.045 * Math.sin(x * 0.045 + this.t * 9) * smooth(u / 60);
    }
    _text(ctx, key, size, max) { // measures a label once and cuts it into pieces that can bend with the cloth
      const id = key + '|' + this.font + '|' + Math.round(max), c = this._m[id]; if (c) return c; let s = String(this.labels[key] || ''); let fs = size; const width = v => ctx.measureText(v).width; ctx.font = `600 ${fs}px ${this.font}`; let w = width(s); if (w > max && w > 0) { fs = Math.max(11, fs * max / w); ctx.font = `600 ${fs}px ${this.font}`; w = width(s); if (w > max) { let g = pieces(s); while (g.length > 1 && width(g.join('') + '…') > max) g.pop(); s = g.join('').trimEnd() + '…'; w = width(s); } }
      const joined = /[\u0590-\u08ff\ufb1d-\ufefc]/.test(s), parts = joined ? [s] : pieces(s); let pre = ''; const out = parts.map(ch => { const x = ctx.measureText(pre).width; pre += ch; return { ch, x, w: ctx.measureText(pre).width - x }; });
      return (this._m[id] = { fs, w, out, s, joined });
    }
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h); const W0 = Math.max(MINW, (w / h) * VH), S = Math.min(h / VH, w / W0); this.resize(W0); const W = this.W, C = this.colors, sx = this.sx, x0 = -W / 2, x1 = W / 2;
      ctx.save(); ctx.translate(w / 2 + this.shake * S, h / 2); ctx.scale(S * (W / (W + 8)), S * (W / (W + 8)));
      const pill = () => { ctx.beginPath(); ctx.moveTo(x0 + R, -H / 2); ctx.arcTo(x1, -H / 2, x1, H / 2, R); ctx.arcTo(x1, H / 2, x0, H / 2, R); ctx.arcTo(x0, H / 2, x0, -H / 2, R); ctx.arcTo(x0, -H / 2, x1, -H / 2, R); ctx.closePath(); };
      ctx.save(); pill(); ctx.clip();
      // ---- the lining and what it says ----
      const lin = C.lining; let g = ctx.createLinearGradient(0, -H / 2, 0, H / 2); g.addColorStop(0, rgb(mix(lin, WHITE, 0.1))); g.addColorStop(1, rgb(mix(lin, BLACK, 0.07))); ctx.fillStyle = g; ctx.fillRect(x0, -H / 2, W, H);
      if (sx > x0) { ctx.save(); ctx.beginPath(); ctx.rect(x0, -H / 2, Math.max(0, sx - x0), H); ctx.clip(); ctx.strokeStyle = rgb(mix(lin, BLACK, 0.5), 0.13); ctx.lineWidth = 1; ctx.beginPath(); for (let x = x0 - H; x < sx + H; x += 24) { ctx.moveTo(x, -H / 2); ctx.lineTo(x + H, H / 2); ctx.moveTo(x + H, -H / 2); ctx.lineTo(x, H / 2); } ctx.stroke();
        const tc = ink(lin, mix(lin, BLACK, 0.86), WHITE), cy = -1.5, base = clamp(1 - (this.lab.confirming + this.lab.done) * 1.6, 0, 1); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
        if (base > 0.01) { ctx.strokeStyle = rgb(tc, 0.3 * base); ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); for (let x = x0 + 30; x < sx; x += 26) { ctx.moveTo(x - 3, cy - 6); ctx.lineTo(x + 3, cy); ctx.lineTo(x - 3, cy + 6); } ctx.stroke(); } // before it counts, only arrows: keep going
        for (const k of ['done', 'confirming']) { const a = smooth(this.state === k ? this.lab[k] * 1.25 : this.lab[k] * 1.5 - 0.5);
          if (a < 0.01) continue; const m = this._text(ctx, k, 19, W - 118), ic = 25, tx = -(m.w + ic) / 2 + 2, up = (1 - a) * (this.state === k ? 7 : -7); ctx.font = `600 ${m.fs}px ${this.font}`; ctx.fillStyle = rgb(tc, a); ctx.fillText(m.s, tx + ic, cy + m.fs * 0.35 + up);
          ctx.strokeStyle = rgb(tc, a); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          if (k === 'done') { const d = smooth(this.tick), L = 20.6; ctx.lineWidth = 3; ctx.setLineDash([L * Math.max(0.0001, d), 60]); ctx.beginPath(); ctx.moveTo(tx, cy + 0.6); ctx.lineTo(tx + 5.2, cy + 5.8); ctx.lineTo(tx + 15.2, cy - 5.4); if (d > 0.01) ctx.stroke(); ctx.setLineDash([]); }
          else { ctx.lineWidth = 2.6; const r = 6.6, b = this.reduced ? -0.9 : this.t * 4.6; ctx.beginPath(); ctx.arc(tx + 7.6, cy, r, b, b + 4.2); ctx.stroke(); }
        } ctx.restore(); }
      // ---- the two halves of the jacket ----
      const fab = C.fabric, N = Math.ceil(W / 4), X = [], G = []; for (let i = 0; i <= N; i++) { const x = x0 + (W * i) / N; X.push(x); G.push(this._gap(x)); }
      const at = x => this._gap(x), edge = (s, x, off = 0) => (s < 0 ? Z - GU * at(x) - off : Z + GL * at(x) + off);
      for (const s of [-1, 1]) {
        const E = X.map((x, i) => (s < 0 ? Z - GU * G[i] : Z + GL * G[i])), path = off => { ctx.beginPath(); X.forEach((x, i) => (i ? ctx.lineTo(x, E[i] + s * off) : ctx.moveTo(x, E[i] + s * off))); };
        const shape = off => { path(off); ctx.lineTo(x1, s * H / 2 + s * 4); ctx.lineTo(x0, s * H / 2 + s * 4); ctx.closePath(); };
        ctx.save(); ctx.beginPath(); ctx.rect(x0, -H, Math.max(0, sx - x0 + 2), 2 * H); ctx.clip(); for (const [o, a] of [[-7, 0.05], [-5, 0.07], [-3, 0.09]]) { shape(o); ctx.fillStyle = `rgba(40,12,0,${a})`; ctx.fill(); } ctx.restore(); // its shadow on the lining
        shape(0); g = ctx.createLinearGradient(0, s < 0 ? -H / 2 : Z, 0, s < 0 ? Z : H / 2); if (s < 0) { g.addColorStop(0, rgb(mix(fab, WHITE, 0.13))); g.addColorStop(1, rgb(mix(fab, BLACK, 0.06))); } else { g.addColorStop(0, rgb(mix(fab, WHITE, 0.03))); g.addColorStop(1, rgb(mix(fab, BLACK, 0.17))); } ctx.fillStyle = g; ctx.fill();
        ctx.save(); shape(0); ctx.clip();
        ctx.strokeStyle = rgb(mix(fab, BLACK, 0.34)); ctx.lineWidth = 13; path(0); ctx.stroke(); // tape
        ctx.strokeStyle = rgb(mix(fab, WHITE, 0.3), 0.5); ctx.lineWidth = 0.9; path(7.3); ctx.stroke(); ctx.strokeStyle = rgb(mix(fab, WHITE, 0.42), 0.85); ctx.lineWidth = 1.1; ctx.lineCap = 'butt'; ctx.setLineDash([4, 2.8]); path(10.2); ctx.stroke(); ctx.setLineDash([]);
        ctx.restore();
      }
      // ---- the label, stitched on the lower half: each letter goes with the cloth ----
      ctx.save(); ctx.beginPath(); X.forEach((x, i) => { const y = Z + GL * G[i] + 2; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.lineTo(x1, H); ctx.lineTo(x0, H); ctx.closePath(); ctx.clip();
      const room0 = this._x0 + 17, room1 = x1 - 17, tcol = ink(fab, [30, 28, 22], [250, 246, 232], [mix(fab, BLACK, 0.05), mix(fab, BLACK, 0.13)]);
      for (const [k, a] of [['idle', 1 - smooth(this.err * 2)], ['error', smooth(this.err * 2 - 1)]]) {
        if (a < 0.01 || this.p > 0.99 && this.open) continue; const m = this._text(ctx, k, FS, room1 - room0), lx = (room0 + room1) / 2 - m.w / 2; ctx.font = `600 ${m.fs}px ${this.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        for (const c of m.out) { if (!c.ch.trim()) continue; const cx = lx + c.x + c.w / 2, gp = m.joined ? 0 : at(cx), al = a * (1 - smooth(gp * 2.1)); if (al < 0.01) continue; const near = Math.exp(-Math.pow((cx - sx - 10) / 16, 2)) * smooth(this.x / 20) * 1.6, rot = m.joined ? 0 : Math.atan2(GL * (at(cx + 1) - at(cx - 1)), 2) * 0.55; ctx.save(); ctx.translate(cx, 19.5 + GL * gp * 0.8 - near + (k === 'error' ? 4 * (1 - a) : 0)); ctx.rotate(rot); ctx.fillStyle = rgb(tcol, al); ctx.fillText(c.ch, 0, m.fs * 0.35 - 3); ctx.restore(); }
      }
      ctx.restore();
      // ---- teeth ----
      const met = C.metal, sweep = this.glint < 1.4 ? lerp(x1 + 40, x0 - 60, smooth(this.glint / 1.1)) : 1e9, n0 = Math.ceil((x0 + 2) / PITCH), n1 = Math.floor((x1 - 4) / PITCH);
      for (const s of [-1, 1]) for (let i = n0; i <= n1; i++) {
        const x = (i + (s > 0 ? 0.5 : 0)) * PITCH, gp = at(x), y = edge(s, x), sl = Math.atan2(edge(s, x + 1) - edge(s, x - 1), 2), lit = Math.exp(-Math.pow((x - sweep) / 22, 2));
        ctx.save(); ctx.translate(x, y); ctx.rotate(sl); const m = mix(met, WHITE, lit * 0.8); ctx.fillStyle = rgb(mix(met, BLACK, 0.55)); ctx.beginPath(); ctx.roundRect(-2.4, s < 0 ? -5.4 : -2.4, 4.8, 8.4, 1.6); ctx.fill(); ctx.fillStyle = rgb(mix(m, BLACK, 0.05)); ctx.beginPath(); ctx.roundRect(-1.95, s < 0 ? -5.4 : -2.8, 3.9, 7.8, 1.4); ctx.fill(); ctx.fillStyle = rgb(mix(m, WHITE, 0.62), 0.9); ctx.beginPath(); ctx.roundRect(-1.25, s < 0 ? -4.7 : -2.2, 1.4, 6, 0.7); ctx.fill(); ctx.restore(); void gp;
      }
      // the stop at the far end
      ctx.fillStyle = rgb(mix(met, BLACK, 0.3)); ctx.beginPath(); ctx.roundRect(x1 - 8.5, Z - 7, 6, 14, 2); ctx.fill(); ctx.fillStyle = rgb(mix(met, WHITE, 0.2)); ctx.beginPath(); ctx.roundRect(x1 - 8, Z - 6.6, 4.4, 12.4, 1.8); ctx.fill();
      // ---- slider and pull tab ----
      const lift = this.lift; ctx.save(); ctx.translate(sx, Z);
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(0.5, 3.5 + lift, 15.5, 13, 0, 0, TAU); ctx.fill();
      const body = () => { ctx.beginPath(); ctx.moveTo(15, -8); ctx.quadraticCurveTo(16.5, 0, 15, 8); ctx.quadraticCurveTo(14, 11, 10, 10.6); ctx.lineTo(-7, 13.4); ctx.quadraticCurveTo(-14.5, 13.6, -14, 8); ctx.quadraticCurveTo(-10.5, 0, -14, -8); ctx.quadraticCurveTo(-14.5, -13.6, -7, -13.4); ctx.lineTo(10, -10.6); ctx.quadraticCurveTo(14, -11, 15, -8); ctx.closePath(); };
      body(); g = ctx.createLinearGradient(-4, -13, 5, 14); g.addColorStop(0, rgb(mix(met, WHITE, 0.72))); g.addColorStop(0.32, rgb(mix(met, WHITE, 0.12))); g.addColorStop(0.62, rgb(mix(met, BLACK, 0.12))); g.addColorStop(1, rgb(mix(met, BLACK, 0.4))); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = rgb(mix(met, BLACK, 0.66), 0.85); ctx.lineWidth = 0.9; ctx.stroke();
      ctx.save(); ctx.scale(0.76, 0.7); body(); ctx.restore(); ctx.strokeStyle = rgb(mix(met, WHITE, 0.8), 0.6); ctx.lineWidth = 0.9; ctx.stroke();
      // tab: a ring through the bridge, then a leather-soft pull in the lining's colour
      ctx.save(); ctx.translate(1, 1); ctx.rotate(-this.a); const k = 1 + 0.05 * lift; ctx.scale(k, k);
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.roundRect(-5.6 + Math.sin(this.a) * 1.5, 8.5 + 2.2, 11.8, 24, 5); ctx.fill();
      ctx.strokeStyle = rgb(mix(met, BLACK, 0.5)); ctx.lineWidth = 3.6; ctx.beginPath(); ctx.roundRect(-3.7, -1.5, 7.4, 13.5, 3.6); ctx.stroke(); ctx.strokeStyle = rgb(mix(met, WHITE, 0.4)); ctx.lineWidth = 2; ctx.stroke();
      g = ctx.createLinearGradient(-6, 0, 6, 0); g.addColorStop(0, rgb(mix(lin, WHITE, 0.24))); g.addColorStop(0.5, rgb(lin)); g.addColorStop(1, rgb(mix(lin, BLACK, 0.2))); ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-5.8, 8.5, 11.6, 23, 4.6); ctx.fill(); ctx.strokeStyle = rgb(mix(lin, BLACK, 0.55), 0.7); ctx.lineWidth = 0.9; ctx.stroke();
      ctx.strokeStyle = rgb(ink(lin, mix(lin, BLACK, 0.6), WHITE), 0.65); ctx.lineCap = 'round'; ctx.lineWidth = 1.3; ctx.beginPath(); for (const y of [16.5, 20, 23.5]) { ctx.moveTo(-2.3, y); ctx.lineTo(2.3, y); } ctx.stroke();
      ctx.restore();
      ctx.fillStyle = rgb(mix(met, BLACK, 0.5)); ctx.beginPath(); ctx.roundRect(-7.6, -3.9, 15.6, 7.8, 3.9); ctx.fill(); g = ctx.createLinearGradient(0, -4, 0, 4); g.addColorStop(0, rgb(mix(met, WHITE, 0.75))); g.addColorStop(1, rgb(mix(met, BLACK, 0.18))); ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-7, -3.3, 14.4, 6.2, 3.1); ctx.fill();
      ctx.restore();
      ctx.restore();
      pill(); ctx.strokeStyle = rgb(mix(fab, BLACK, 0.45), 0.55); ctx.lineWidth = 1; ctx.stroke();
      ctx.restore();
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, STATES, VH, MINW };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let voice = null;
  function announce(text) { // one shared, invisible live region
    if (!voice || !voice.isConnected) { voice = document.createElement('div'); voice.setAttribute('role', 'status'); voice.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap'; document.body.appendChild(voice); }
    voice.textContent = ''; setTimeout(() => { voice.textContent = text; }, 60);
  }

  class ZipConfirmElement extends HTMLElement {
    static get observedAttributes() { return ['label', 'busy-label', 'done-label', 'error-label', 'fabric', 'lining', 'metal', 'hint', 'disabled', 'reset-after']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:320px;height:88px;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;outline:none;vertical-align:middle}:host([disabled]){opacity:.5}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}.ring{position:absolute;box-sizing:border-box;border:2px solid var(--zip-focus-ring,#2F6FE4);opacity:0;pointer-events:none}:host(:focus-visible) .ring{opacity:1}</style><canvas aria-hidden="true"></canvas><div class="ring"></div>';
      this.canvas = this.shadowRoot.querySelector('canvas'); this.ctx = this.canvas.getContext('2d'); this._ring = this.shadowRoot.querySelector('.ring');
      this.scene = new Scene({ reduced: reducedQ ? reducedQ.matches : false }); this._state = 'idle'; this._raf = 0; this._visible = true; this._job = 0; this._frame = this._frame.bind(this);
      this._pt = e => { const b = this.getBoundingClientRect(), s = this._scale(b.width, b.height) || 1; return [(e.clientX - b.left - b.width / 2) / s, (e.clientY - b.top - b.height / 2) / s]; };
      this._down = e => {
        if (e.button > 0 || e.isPrimary === false || (e.ctrlKey && e.pointerType === 'mouse') || this._off()) return; const [x, y] = this._pt(e); this._press = { x: e.clientX, id: e.pointerId };
        if (this.scene.take(x, y)) { this._id = e.pointerId; try { this.setPointerCapture(e.pointerId); } catch (_) { /* synthetic event */ } this._wake(); }
      };
      this._move = e => {
        if (this.scene.held && e.pointerType === 'mouse' && !(e.buttons & 1)) this.scene.cancel(); // the button came up somewhere we could not see
        const [x, y] = this._pt(e); if (this.scene.held) { if (e.pointerId === this._id) this.scene.move(x, y); } else if (e.pointerType === 'mouse' && !this._off()) { const on = this.scene.hits(x, y) && !this.scene.open; this.scene.setHover(on); this.style.cursor = on ? 'grab' : ''; } this._wake();
      };
      this._up = e => { if (this.scene.held && e.pointerId === this._id) { this.scene.drop(); this._wake(); } };
      this._lost = e => { if (e.type === 'pointercancel') this._press = null; if (this.scene.held && (e.pointerId == null || e.pointerId === this._id)) { this.scene.cancel(); this._wake(); } };
      this._leave = () => { this.scene.setHover(false); this._wake(); };
      this._click = e => { const p = this._press; this._press = null; if (this._off()) return; if (!e.detail) this.confirm(); else if (!p || Math.abs(e.clientX - p.x) < 8) { this.scene.tug(); this._wake(); } }; // a tap only shows what to pull; assistive tech and el.click() confirm
      this._key = e => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); if (!e.repeat && !this._off()) this.confirm(); };
      this._rm = () => { this.scene.reduced = reducedQ.matches; if (!this.scene.held) this.scene.settle(); this._paint(); this._wake(); };
      this._vis = () => { if (document.hidden) { this.scene.cancel(); this._flush(); this._stop(); } else this._wake(); };
    }
    _off() { return this.hasAttribute('disabled'); }
    _scale(w, h) { const W0 = Math.max(MINW, (w / h) * VH); return Math.min(h / VH, w / W0) * (W0 / (W0 + 8)); }
    _read() {
      const g = (n, d) => { const v = this.getAttribute(n); return v == null ? d : v; }, s = this.scene; s.setLabels({ idle: g('label', 'Slide to confirm'), confirming: g('busy-label', 'One moment…'), done: g('done-label', 'Confirmed'), error: g('error-label', 'Try again') });
      s.setColors({ fabric: g('fabric'), lining: g('lining'), metal: g('metal') }); s.hint = g('hint') !== 'off' && !this._off(); if (this.isConnected) s.font = getComputedStyle(this).fontFamily || s.font; s._m = {};
    }
    _aria() {
      const s = this.scene.state, own = this.getAttribute('aria-label'), S = (k, v) => { if (this.getAttribute(k) !== v) this.setAttribute(k, v); }; S('role', 'button'); const L = this.scene.labels[s] || this.scene.labels.idle; if (own == null || own === this._al) S('aria-label', (this._al = L));
      S('aria-busy', String(s === 'confirming')); if (this._off() || this.scene.open) S('aria-disabled', 'true'); else this.removeAttribute('aria-disabled');
      if (this._off()) { if (this.getAttribute('tabindex') === '0') this.removeAttribute('tabindex'); } else if (!this.hasAttribute('tabindex')) S('tabindex', '0');
    }
    _fit() {
      const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return; const d = Math.min(window.devicePixelRatio || 1, 3), W = Math.round(w * d), H2 = Math.round(h * d); if (this.canvas.width !== W || this.canvas.height !== H2) { this.canvas.width = W; this.canvas.height = H2; } this._d = d; this._w = w; this._h = h; this._paint();
      const s = this._scale(w, h), rw = this.scene.W * s + 8, rh = H * s + 8, k = this._ring.style; k.width = rw + 'px'; k.height = rh + 'px'; k.left = (w - rw) / 2 + 'px'; k.top = (h - rh) / 2 + 'px'; k.borderRadius = R * s + 4 + 'px';
    }
    _paint() { if (!this._w) return; this.ctx.setTransform(this._d, 0, 0, this._d, 0, 0); this.scene.draw(this.ctx, this._w, this._h); }
    _evts() { return [['pointerdown', this._down], ['pointermove', this._move], ['pointerup', this._up], ['pointercancel', this._lost], ['lostpointercapture', this._lost], ['pointerleave', this._leave], ['click', this._click], ['keydown', this._key]]; }
    connectedCallback() {
      for (const [n, f] of this._evts()) this.addEventListener(n, f); document.addEventListener('visibilitychange', this._vis); if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => { this._fit(); this._wake(); }); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; if (this._visible) this._wake(); else { this.scene.cancel(); this._flush(); this._stop(); } }); this._io.observe(this); }
      this._connected = true; this._read(); this._aria(); this._fit(); this._arm(); this._wake(); if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { if (this._connected) { this._read(); this._paint(); } });
    }
    disconnectedCallback() {
      this._connected = false; this._stop(); clearTimeout(this._timer); for (const [n, f] of this._evts()) this.removeEventListener(n, f); document.removeEventListener('visibilitychange', this._vis); if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      if (this._ro) { this._ro.disconnect(); this._ro = null; } if (this._io) { this._io.disconnect(); this._io = null; } this.scene.abort(); if (!this.scene.open) this.scene.settle(); this.scene.setHover(false); this._press = null;
    }
    attributeChangedCallback(n, o, v) { if (o === v) return; if (n === 'reset-after') { if (this._connected) this._arm(); return; } this._read(); if (n === 'disabled') { this.scene.abort(); this.scene.setHover(false); } if (this._connected) this._aria(); this._paint(); this._wake(); }
    get state() { return this.scene.state; }
    get disabled() { return this._off(); } set disabled(v) { this.toggleAttribute('disabled', !!v); }
    confirm() { if (this._off() || !this.scene.unzip()) return; if (!this._running()) { this.scene.x = this.scene.span; if (this.scene.update(0.001)) this._arrive(); this._paint(); } this._wake(); }
    done() { this._job++; this._go('done'); }
    fail() { this._job++; this._go('error'); }
    reset() { this._job++; this._go('idle'); }
    _running() { return this._connected && this._visible && !document.hidden; }
    _flush() { const s = this.scene; if (s.auto > 0 && !s.open) { s.x = s.span; if (s.update(0.001)) this._arrive(); } } // scrolled away in the last stretch: it still counts
    _go(s) { const j = !this._running(); this.scene.setState(s, j); if (j) this._paint(); this._sync(); this._wake(); }
    _arrive() { // the zip has reached the end; it never says "done" over a handler that broke
      const job = ++this._job; let p = null; const wait = q => { p = p || q; }; this.scene.setState('confirming'); const ev = new CustomEvent('confirm', { detail: { wait }, bubbles: true, cancelable: true }); let threw = false; const oops = () => { threw = true; };
      window.addEventListener('error', oops); this.dispatchEvent(ev); window.removeEventListener('error', oops); if (job !== this._job) return; // a handler already answered
      if (!p && threw) { this._sync(); this.fail(); return; } if (!p && ev.defaultPrevented) { this._sync(); return; } if (!p) { this._go('done'); return; } this._sync(); Promise.resolve(p).then(() => { if (job === this._job) this.done(); }, () => { if (job === this._job) this.fail(); });
    }
    _arm() { clearTimeout(this._timer); const ms = parseFloat(this.getAttribute('reset-after')) || 0; if (this._connected && this.scene.state === 'done' && ms > 0) this._timer = setTimeout(() => this.reset(), ms); }
    _sync() { const s = this.scene.state; if (s === this._state) return; this._state = s; this._aria(); this.style.cursor = ''; if (this._connected && s !== 'idle') announce(this.scene.labels[s]); this._arm(); this.dispatchEvent(new CustomEvent('statechange', { detail: { state: s }, bubbles: true })); }
    _wake() { clearTimeout(this._nap); if (this._running() && !this._raf) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { clearTimeout(this._nap); if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) {
      this._raf = 0; const dt = Math.max(0, now - this._last) / 1000; this._last = now; const hit = this.scene.update(dt); if (hit) this._arrive(); this._paint(); if (this._raf || !this._running()) return;
      if (this.scene.busy) this._raf = requestAnimationFrame(this._frame); else { const w = this.scene.wait; if (w > 0) this._nap = setTimeout(() => { this.scene.quiet = 9; this._wake(); }, w * 1000); } // at rest nothing is drawn; a timer brings the next hint
    }
  }
  ZipConfirmElement.Scene = Scene; root.ZipConfirm = ZipConfirmElement;
  if (!customElements.get('zip-confirm')) customElements.define('zip-confirm', ZipConfirmElement);
})(typeof window !== 'undefined' ? window : globalThis);
