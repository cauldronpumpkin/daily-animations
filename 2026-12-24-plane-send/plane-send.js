/*!
 * <plane-send> — a send button with a story: it curls up into a little spinning globe while its paper plane circles it,
 * then opens again as a green "Sent" with the plane flying off, or the plane tumbles home and it asks you to try again.
 * Live SVG with spring physics. No dependencies, one file.
 *
 *   <script src="plane-send.js"></script>
 *   <plane-send label="Send" sent-label="Sent" error-label="Try again" style="height:64px"></plane-send>
 *   <script>
 *     const b = document.querySelector('plane-send');
 *     // resolves = sent, rejects = error (fetch also resolves on a 500, so check r.ok)
 *     b.addEventListener('send', e => e.detail.wait(fetch('/messages', { method: 'POST' }).then(r => { if (!r.ok) throw r; })));
 *   </script>
 *
 * States (attribute or methods): idle, sending, sent, error. A tap in idle or error starts sending.
 * Attributes: state, label, sending-label (screen readers, and shown with reduced motion), sent-label, error-label,
 *             reset-after="2600" (ms the "Sent" stays before the button is ready again; 0 = stay), disabled
 * Properties: el.state
 * Methods:    el.send(), el.sent(), el.fail(), el.reset(). A fast answer waits until the plane has gone once around.
 * Events:     "send" (detail.wait(promise)) on a tap; "statechange" (detail.state)
 * CSS:        --plane-color, --plane-sent-color, --plane-error-color, --plane-text, --plane-focus-ring; the font is inherited
 * The button is real for assistive tech: role="button", keyboard, aria-busy, spoken status. Honours prefers-reduced-motion.
 * The scene engine (PlaneSend.Scene) also runs in Node and returns SVG markup, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, PI = Math.PI;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const f2 = x => Math.round(x * 100) / 100;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const wrap = a => { while (a > PI) a -= TAU; while (a < -PI) a += TAU; return a; };

  // ---- tiny retained tree: the same nodes serialize to a string (Node) or mount as live SVG (browser) ----
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  function h(tag, a = {}, kids = [], text = null) { return { tag, a: Object.assign({}, a), kids, el: null, text }; }
  function set(n, k, v) { if (typeof v === 'number') v = f2(v); if (n.a[k] === v) return; n.a[k] = v; if (n.el) n.el.setAttribute(k, v); }
  function setText(n, s) { if (n.text === s) return; n.text = s; if (n.el) n.el.textContent = s; }
  function toStr(n) { const at = Object.entries(n.a).map(([k, v]) => ` ${k}="${esc(v)}"`).join(''); return n.kids.length || n.text != null ? `<${n.tag}${at}>${n.text != null ? esc(n.text) : ''}${n.kids.map(toStr).join('')}</${n.tag}>` : `<${n.tag}${at}/>`; }
  function mount(n, doc) { const el = doc.createElementNS('http://www.w3.org/2000/svg', n.tag); for (const [k, v] of Object.entries(n.a)) el.setAttribute(k, v); if (n.text != null) el.textContent = n.text; n.kids.forEach(k => el.appendChild(mount(k, doc))); n.el = el; return el; }

  const STATES = ['idle', 'sending', 'sent', 'error'];
  const COLORS = { main: '#3562F5', ok: '#0F7F57', bad: '#CF3340', text: '#FFFFFF' };
  // geometry in drawing units: the button is 52 tall in a 76-tall picture, centred on 0,0
  const BH = 52, R = BH / 2, VH = 76, FS = 18, ICON_X = 33, TEXT_X = 53, PAD_R = 25, SIDE = 13;
  const RX = 45, RY = 13, TILT = -0.32, OMEGA = TAU / 1.55, REST_A = -0.32;
  const PUFFS = 16, PUFF_GAP = 6.5, PUFF_LIFE = 0.62, KEYS = ['idle', 'sending', 'sent', 'error'];

  class Scene {
    constructor(opts = {}) {
      this.reduced = !!opts.reduced; this.colors = Object.assign({}, COLORS, opts.colors); this.font = opts.font || 'Inter, system-ui, sans-serif';
      this.setLabels(opts.labels || {}, opts.measure);
      this.t = 0; this.since = 9; this.want = null; this.hover = 0; this.hoverT = 0; this.press = 0; this.pressT = 0; this.spin = 0;
      this.shake = 0; this.shakeV = 0; this.pop = 0; this.popV = 0; this.tumble = 0; this.a = PI; this.launch = 0;
      this.puffs = Array.from({ length: PUFFS }, () => ({ age: 9 })); this.pi = 0; this.travel = 0;
      this.p = { x: 0, y: 0, vx: 0, vy: 0, ang: REST_A, op: 1, z: 1, fly: 0, sx: 1 };
      this._jump(STATES.includes(opts.state) ? opts.state : 'idle'); this._build();
    }
    setLabels(l, measure) { // measure(text) gives the width of a label at 18 units, weight 600
      const m = measure || (s => s.length * FS * 0.56); this.labels = Object.assign({ idle: 'Send', sending: 'Sending…', sent: 'Sent', error: 'Try again' }, l); this.tw = {}; this.pw = {};
      for (const k of KEYS) { this.tw[k] = m(this.labels[k]); this.pw[k] = this.tw[k] ? TEXT_X + this.tw[k] + PAD_R : BH; }
      const old = this.w; this.W = Math.max(...KEYS.filter(k => k !== 'sending' || this.reduced).map(k => this.pw[k]), 2 * RX + 24) + SIDE * 2;
      if (old != null && this.since > 1) this.w = this._width(this.state);
      if (this.tn) KEYS.forEach(k => setText(this.tn[k].t, this.labels[k]));
    }
    _width(s) { return s === 'sending' && !this.reduced ? BH : this.pw[s]; }
    _icon(k) { return this.tw[k] ? -this.pw[k] / 2 + ICON_X : 0; } // no label: the icon sits in the middle
    _dock() { return { x: this._icon(this.state === 'sending' && !this.reduced ? 'idle' : this.state), y: 0 }; }
    _jump(s) {
      this.state = s; this.w = this._width(s); this.wv = 0; this.ok = s === 'sent' ? 1 : 0; this.bad = s === 'error' ? 1 : 0; this.globe = s === 'sending' && !this.reduced ? 1 : 0; this.check = s === 'sent' ? 1 : 0; this.want = null; this.since = 9;
      this.lab = {}; for (const k of KEYS) this.lab[k] = k === s && (k !== 'sending' || this.reduced) ? 1 : 0;
      const p = this.p, d = this._dock(); this.mode = s === 'sending' && !this.reduced ? 'orbit' : s === 'sent' ? 'gone' : 'dock';
      if (this.mode === 'orbit') { this.launch = 1; const o = this._orbit(this.a = PI * 0.6); Object.assign(p, { x: o.x, y: o.y, vx: 0, vy: 0, op: 1, z: o.z, fly: 1 }); } else Object.assign(p, { x: d.x, y: d.y, vx: 0, vy: 0, ang: REST_A, op: s === 'sent' ? 0 : 1, z: 1, fly: 0, sx: 1 });
      this.puffs.forEach(q => { q.age = 9; });
    }
    setHover(on) { this.hoverT = on ? 1 : 0; }
    setPress(on) { this.pressT = on ? 1 : 0; }
    // returns true when the state was accepted; leaving "sending" waits for the plane to come round to the front
    setState(s, jump) {
      if (!STATES.includes(s)) return false;
      if (jump) { this._jump(s); return true; }
      if (s === this.state) { this.want = null; return false; }
      if (this.state === 'sending' && !this.reduced && s !== 'idle') { this.want = s; return true; }
      this._enter(s); return true;
    }
    _enter(s) {
      const from = this.state, p = this.p; this.state = s; this.since = 0; this.want = null;
      if (this.reduced) { this.mode = s === 'sent' ? 'gone' : 'dock'; return; }
      if (s === 'sending') { // take off from wherever the plane is
        this.mode = 'orbit'; this.launch = 0; this.a = PI * 0.74; this.travel = 0; this.rush = 0; p.ang = wrap(p.ang + this.tumble); this.tumble = 0;
        if (from === 'sent') this._comeIn(); this.from = { x: p.x, y: p.y }; p.vx += Math.cos(p.ang) * 135; p.vy += Math.sin(p.ang) * 135; this.popV -= 2.2; // it sets off nose first
      } else if (s === 'sent') { this.mode = 'away'; if (Math.hypot(p.vx, p.vy) < 20) { p.vx = Math.cos(p.ang) * 20; p.vy = Math.sin(p.ang) * 20; } this.speed = Math.max(120, Math.hypot(p.vx, p.vy)); this.popV += 5.5; }
      else { if (p.op < 0.05 || p.z < 0) this._comeIn(); this.mode = 'dock'; if (s === 'error') { this.shakeV += 260; this.tumble = from === 'sending' ? -TAU : 0; } }
    }
    _comeIn() { const d = this._dock(); Object.assign(this.p, { x: d.x - 46, y: 9, vx: 150, vy: -30, ang: -0.1, op: 0, z: 1, fly: 1, sx: 1 }); this.from = { x: d.x, y: 0 }; }
    _orbit(a) { const x = RX * Math.cos(a), y = RY * Math.sin(a), c = Math.cos(TILT), s = Math.sin(TILT); return { x: x * c - y * s, y: x * s + y * c, z: Math.sin(a) }; }
    _goal() { // where the plane wants to be right now
      if (this.mode === 'orbit') { const L = smooth(this.launch), o = this._orbit(this.a); return { x: lerp(this.from ? this.from.x : o.x, o.x, L), y: lerp(this.from ? this.from.y : o.y, o.y, L) + 3 * Math.sin(PI * L), z: this.launch < 0.6 ? 1 : o.z }; }
      const d = this._dock(), k = this.hover * (1 - this.pressT); return { x: d.x + 2.4 * k, y: d.y - 1.8 * k, z: 1 };
    }
    update(dt) {
      dt = clamp(dt || 0, 0, 0.1); const red = this.reduced, p = this.p; let left = dt;
      while (left > 1e-6) {
        const q = Math.min(left, 1 / 240); left -= q; this.t += q; this.since += q;
        const ap = (c, t, r) => c + (t - c) * (1 - Math.exp(-r * q));
        // leave "sending" once the plane has gone around, while it crosses in front of the globe
        if (this.want && this.state === 'sending') { const f = ((this.a % TAU) + TAU) % TAU; if (this.since > 0.6 && f > PI * 0.3 && f < PI * 0.62) this._enter(this.want); }
        const s = this.state, G0 = this.mode === 'orbit' ? this._goal() : null;
        if (this.mode === 'orbit') { this.launch = Math.min(1, this.launch + q / 0.62); this.rush = ap(this.rush || 0, this.want ? 1 : 0, 5); this.a -= OMEGA * q * lerp(0.5, 1, smooth(this.launch)) * (1 + 1.1 * this.rush); } // once the answer is in, it hurries home
        // the button's width, colour, globe, check and labels
        const tw = this._width(s), kW = red ? 500 : s === 'sending' ? 210 : 170, cW = red ? 44.7 : s === 'sending' ? 25 : 18;
        if (red) { this.w = tw; this.wv = 0; } this.wv += (kW * (tw - this.w) - cW * this.wv) * q; this.w += this.wv * q; if (this.w < BH - 5) { this.w = BH - 5; this.wv = Math.max(0, this.wv); }
        this.ok = ap(this.ok, s === 'sent' ? 1 : 0, 11); this.bad = ap(this.bad, s === 'error' ? 1 : 0, 11);
        this.globe = ap(this.globe, s === 'sending' && !red && this.since > 0.16 ? 1 : 0, s === 'sending' ? 9 : 16); this.spin += q * 1.5;
        const drawn = s === 'sent' ? clamp((this.since - (red ? 0 : 0.14)) / 0.3, 0, 1) : 0; this.check = s === 'sent' ? Math.max(this.check, drawn) : ap(this.check, 0, 18);
        for (const k of KEYS) { const on = k === s && (k !== 'sending' || red) && (red || this.since > (s === 'sent' ? 0.24 : s === 'error' ? 0.24 : 0.1) || this.lab[k] > 0.5); this.lab[k] = ap(this.lab[k], on ? 1 : 0, on ? 12 : 22); }
        this.hover = ap(this.hover, this.hoverT, 14); this.press = ap(this.press, this.pressT, 28);
        this.shakeV += (-900 * this.shake - 13 * this.shakeV) * q; this.shake += this.shakeV * q; this.popV += (-320 * this.pop - 14 * this.popV) * q; this.pop += this.popV * q;
        this.tumble = Math.abs(this.tumble) < 0.004 ? 0 : ap(this.tumble, 0, 5.5);
        // the plane
        if (this.mode === 'away') { // it steers itself to the upper right and shoots off
          const cur = Math.atan2(p.vy, p.vx), na = cur + wrap(-0.5 - cur) * (1 - Math.exp(-6 * q)); this.speed += 620 * q; p.vx = Math.cos(na) * this.speed; p.vy = Math.sin(na) * this.speed; p.x += p.vx * q; p.y += p.vy * q; p.z = 1; p.ang = na; p.sx = ap(p.sx, 1, 10);
          if (p.x > this.w / 2 + 16 || p.y < -R - 14 || this.since > 0.7) p.op = ap(p.op, 0, 17); if (p.op < 0.01) { p.op = 0; this.mode = 'gone'; }
        } else if (this.mode === 'gone') p.op = red ? ap(p.op, 0, 16) : 0;
        else {
          const g = this._goal(), orb = this.mode === 'orbit', k = orb ? 420 : red ? 500 : 130, c = orb ? 41 : red ? 44.7 : 19;
          if (red) { p.x = g.x; p.y = g.y; p.vx = p.vy = 0; }
          const tvx = orb ? (g.x - G0.x) / q : 0, tvy = orb ? (g.y - G0.y) / q : 0;
          p.vx += (k * (g.x - p.x) + c * (tvx - p.vx)) * q; p.vy += (k * (g.y - p.y) + c * (tvy - p.vy)) * q; p.x += p.vx * q; p.y += p.vy * q; p.z = g.z;
          const sp = Math.hypot(p.vx, p.vy), dist = Math.hypot(g.x - p.x, g.y - p.y);
          if (orb) { const m = Math.atan2(p.vy, p.vx); p.ang += wrap(m - p.ang) * (1 - Math.exp(-(14 + sp * 0.12) * q)) * smooth((sp - 25) / 75); p.sx = ap(p.sx, lerp(0.62, 1, smooth(sp / (RX * OMEGA * 0.85))), 16); } // turning towards or away from you, it looks shorter
          else { const m = sp > 60 && dist > 16 ? Math.atan2(p.vy, p.vx) : REST_A - 0.2 * this.hover; p.ang += wrap(m - p.ang) * (1 - Math.exp(-11 * q)); p.sx = ap(p.sx, 1, 10); }
          p.op = ap(p.op, 1, 14);
        }
        p.fly = ap(p.fly, this.mode === 'orbit' || this.mode === 'away' ? 1 : 0, this.mode === 'orbit' ? 14 : 9);
        for (const o of this.puffs) o.age += q * (s === 'sending' ? 1 : 3); // the old trail clears before the new label is read
        if (!red && (this.mode === 'orbit' || (this.mode === 'away' && p.op > 0.3 && p.x > this.w / 2))) { this.travel += Math.hypot(p.vx, p.vy) * q; if (this.travel > PUFF_GAP) { this.travel %= PUFF_GAP; const o = this.puffs[this.pi++ % PUFFS]; o.x = p.x - Math.cos(p.ang) * 9; o.y = p.y - Math.sin(p.ang) * 9; o.z = p.z; o.age = 0; } }
      }
    }
    get busy() {
      if (this.state === 'sending' && !this.reduced) return true; const s = this.state, d = this._goal(), p = this.p, n = (a, b) => Math.abs(a - b) > 0.004;
      return this.since < 0.6 || Math.abs(this._width(s) - this.w) + Math.abs(this.wv) > 0.05 || n(this.ok, +(s === 'sent')) || n(this.bad, +(s === 'error')) || n(this.hover, this.hoverT) || n(this.press, this.pressT) || this.check > 0.004 && this.check < 1 || this.globe > 0.004 ||
        Math.abs(this.shake) + Math.abs(this.shakeV) * 0.05 > 0.02 || Math.abs(this.pop) + Math.abs(this.popV) * 0.05 > 0.002 || this.tumble !== 0 || this.puffs.some(o => o.age < PUFF_LIFE) || KEYS.some(k => this.lab[k] > 0.004 && this.lab[k] < 0.996) || (this.mode === 'gone' ? p.op > 0.004 : this.mode === 'away' || n(p.op, 1) || Math.abs(p.x - d.x) + Math.abs(p.y - d.y) + Math.abs(p.vx) * 0.05 + Math.abs(p.vy) * 0.05 > 0.03 || p.fly > 0.004);
    }
    _build() {
      const C = this.colors, st = o => ({ style: Object.entries(o).map(([k, v]) => `${k}:${v}`).join(';') }), id = 'ps' + (Scene.uid = (Scene.uid || 0) + 1), r = this.n = {};
      r.clipR = h('rect', { height: BH, y: -R, rx: R }); const rect = a => h('rect', Object.assign({ height: BH, y: -R, rx: R }, a));
      const defs = h('defs', {}, [h('clipPath', { id: id + 'c' }, [r.clipR]), h('linearGradient', { id: id + 'g', x1: 0, y1: 0, x2: 0, y2: 1 }, [h('stop', { offset: '0%', 'stop-color': '#fff', 'stop-opacity': 0.13 }), h('stop', { offset: '55%', 'stop-color': '#fff', 'stop-opacity': 0.02 }), h('stop', { offset: '100%', 'stop-color': '#000', 'stop-opacity': 0.1 })])]);
      r.pill = [rect(st({ fill: C.main })), rect(st({ fill: C.ok })), rect(st({ fill: C.bad })), rect({ fill: `url(#${id}g)` })];
      const line = { fill: 'none', 'stroke-width': 1.5, 'stroke-opacity': 0.5 };
      r.mer = Array.from({ length: 4 }, () => h('path', Object.assign({}, line, st({ stroke: C.text }))));
      r.lat = h('path', Object.assign({ d: `M-26 -9.5Q0 -3.5 26 -9.5M-26 4Q0 12 26 4` }, line, st({ stroke: C.text })));
      r.globe = h('g', { transform: 'rotate(-14)' }, [...r.mer, r.lat]);
      this.tn = {}; for (const k of KEYS) { const t = h('text', Object.assign({ 'font-size': FS, 'font-weight': 600, 'font-family': this.font, y: 6.4 }, st({ fill: C.text })), [], this.labels[k]); this.tn[k] = { t, g: h('g', {}, [t]) }; }
      r.check = h('path', Object.assign({ d: 'M-8 0.6L-2.4 6.2L8.4 -5.4', fill: 'none', 'stroke-width': 3.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': '24 40' }, st({ stroke: C.text })));
      r.inner = h('g', { 'clip-path': `url(#${id}c)` }, [r.globe, ...KEYS.map(k => this.tn[k].g), r.check]);
      const plane = () => { // paper plane, nose to the right: a far wing, the fold, and the near wing
        const out = h('path', Object.assign({ d: 'M13 0L-10.5 -9.5L-6 0L-10.5 9.5Z', 'stroke-linejoin': 'round' }, st({ stroke: C.main, fill: C.main })));
        return { out, g: h('g', {}, [out, h('path', { d: 'M13 0L-10.5 -9.5L-6 0Z', fill: '#FFFFFF' }), h('path', { d: 'M13 0L-10.5 9.5L-6 0Z', fill: '#D3DFFF' })]) };
      };
      r.back = plane(); r.front = plane();
      const puff = () => h('circle', st({ fill: C.main })); r.pb = this.puffs.map(puff); r.pf = this.puffs.map(puff); r.pw = this.puffs.map(() => h('circle', st({ fill: C.text })));
      r.body = h('g', {}, [...r.pill, r.inner]); r.all = h('g', {}, [...r.pb, r.back.g, r.body, ...r.pf, ...r.pw, r.front.g]);
      this.root = h('svg', { xmlns: 'http://www.w3.org/2000/svg', width: '100%', height: '100%', preserveAspectRatio: 'xMidYMid meet' }, [defs, r.all]);
    }
    paint() {
      const r = this.n, w = this.w, p = this.p; set(this.root, 'viewBox', `${f2(-this.W / 2)} ${-VH / 2} ${f2(this.W)} ${VH}`);
      set(r.all, 'transform', `translate(${f2(this.shake)} 0)`); const sq = clamp(this.wv * 0.00012, -0.06, 0.06), k = 1 + this.pop * 0.22 - 0.045 * this.press;
      set(r.body, 'transform', `scale(${f2(k * 1000) / 1000} ${f2(k * (1 - sq) * 1000) / 1000})`);
      for (const n of [...r.pill, r.clipR]) { set(n, 'x', -w / 2); set(n, 'width', w); }
      set(r.pill[0], 'opacity', this.ok > 0.99 || this.bad > 0.99 ? 0 : 1); set(r.pill[1], 'opacity', this.ok); set(r.pill[2], 'opacity', this.bad);
      set(r.globe, 'opacity', f2(smooth(this.globe))); if (this.globe > 0.004) r.mer.forEach((m, i) => { const a = ((this.spin + (i * PI) / 4) % PI + PI) % PI, x = Math.cos(a) * 27 * 1.33; set(m, 'd', `M0 -28C${f2(x)} -20 ${f2(x)} 20 0 28`); });
      for (const s of KEYS) { const o = this.tn[s], a = smooth(this.lab[s]), left = -this.pw[s] / 2 + TEXT_X; set(o.g, 'opacity', f2(a)); set(o.t, 'x', f2(left + (1 - a) * (this.state === 'sending' ? -8 : 8))); }
      const cx = this._icon('sent'); set(r.check, 'transform', `translate(${f2(cx)} 0)`); set(r.check, 'stroke-dashoffset', f2(24.5 * (1 - (this.state === 'sent' ? smooth(this.check) : 1)))); set(r.check, 'opacity', this.check > 0.01 ? f2(this.state === 'sent' ? 1 : this.check) : 0);
      const orb = this.mode === 'orbit' ? smooth(this.launch) : 0, front = p.z >= 0, sc = (this.mode === 'orbit' ? lerp(1, 0.84 + 0.14 * p.z, orb) : 1) * (1 - 0.08 * this.press) * lerp(0.92, 1, p.fly);
      const tf = `translate(${f2(p.x)} ${f2(p.y)}) rotate(${f2(((p.ang + this.tumble) * 180) / PI)}) scale(${f2(sc * p.sx)} ${f2(sc)})`;
      // the blue outline is for the page behind it, so it fades over a green or red button
      for (const [n, on] of [[r.front, front], [r.back, !front]]) { set(n.g, 'opacity', on ? f2(p.op) : 0); if (on) { set(n.g, 'transform', tf); const inside = Math.max(this.ok, this.bad) * smooth((w / 2 - Math.abs(p.x)) / 14); set(n.out, 'stroke-width', f2(3.4 * p.fly)); set(n.out, 'opacity', f2(smooth(p.fly * 12) * (1 - inside))); } }
      this.puffs.forEach((o, i) => {
        const u = o.age / PUFF_LIFE, a = u < 1 ? (1 - u) * 0.75 * smooth(u / 0.08) : 0, in_ = u < 1 && Math.hypot(clamp(Math.abs(o.x) - (w / 2 - R), 0, 1e9), o.y) < R - 0.5, rr = 1.9 - 0.9 * Math.min(1, u);
        for (const [n, on] of [[r.pb[i], !in_ && o.z < 0], [r.pf[i], !in_ && o.z >= 0], [r.pw[i], in_ && o.z >= 0]]) { set(n, 'opacity', on ? f2(a) : 0); if (on && a) { set(n, 'cx', o.x); set(n, 'cy', o.y); set(n, 'r', rr); } }
      });
      return this.root;
    }
    svg() { return toStr(this.paint()); }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, STATES, VH, FS };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const VARS = { main: `var(--plane-color,${COLORS.main})`, ok: `var(--plane-sent-color,${COLORS.ok})`, bad: `var(--plane-error-color,${COLORS.bad})`, text: `var(--plane-text,${COLORS.text})` };
  let ruler = null, voice = null;
  function announce(text) { // one shared, invisible live region: screen readers do not reliably speak changes inside a button
    if (!voice || !voice.isConnected) { voice = document.createElement('div'); voice.setAttribute('role', 'status'); voice.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap'; document.body.appendChild(voice); }
    voice.textContent = ''; setTimeout(() => { voice.textContent = text; }, 60);
  }

  class PlaneSendElement extends HTMLElement {
    static get observedAttributes() { return ['state', 'label', 'sending-label', 'sent-label', 'error-label', 'disabled']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style></style><style>:host{display:inline-block;position:relative;height:64px;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;outline:none;vertical-align:middle}:host([disabled]){cursor:default;opacity:.5}:host([state=sending]),:host([state=sent]){cursor:default}svg{position:absolute;inset:0;display:block;overflow:visible;pointer-events:none}.ring{position:absolute;box-sizing:border-box;border:2px solid var(--plane-focus-ring,#1F3FA8);border-radius:999px;opacity:0;transition:opacity .12s;pointer-events:none}:host(:focus-visible) .ring{opacity:1}</style><div class="ring"></div>';
      const q = s => this.shadowRoot.querySelector(s); this._css = q('style'); this._ring = q('.ring');
      this.scene = new Scene({ state: this.getAttribute('state') || 'idle', labels: this._labels(), measure: this._measure(), colors: VARS, font: 'inherit', reduced: reducedQ ? reducedQ.matches : false });
      this._svg = mount(this.scene.paint(), document); this._svg.setAttribute('aria-hidden', 'true'); this.shadowRoot.insertBefore(this._svg, this._ring); this._size();
      this._raf = 0; this._visible = true; this._ran = false; this._timer = 0; this._job = 0; this._state = this.scene.state;
      this._frame = this._frame.bind(this);
      this._down = e => { if (e.button > 0 || !this._can()) return; this.scene.setPress(true); this._wake(); };
      this._up = () => { this.scene.setPress(false); this._wake(); };
      this._enterP = e => { if (e.pointerType === 'mouse' && !this._off()) { this.scene.setHover(true); this._wake(); } };
      this._leave = () => { this.scene.setHover(false); this.scene.setPress(false); this._wake(); };
      this._click = () => { if (this._can()) this._start(); };
      this._key = e => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); if (!e.repeat && this._can()) { this.scene.setPress(true); this._wake(); if (e.key === 'Enter') { this.scene.setPress(false); this._start(); } } };
      this._keyUp = e => { if (e.key === ' ' && this.scene.pressT) { this.scene.setPress(false); if (this._can()) this._start(); this._wake(); } };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this.scene.setState(this.scene.want || this.scene.state, true); this._relabel(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _labels() { const g = (n, d) => { const v = this.getAttribute(n); return v == null ? d : v; }; return { idle: g('label', 'Send'), sending: g('sending-label', 'Sending…'), sent: g('sent-label', 'Sent'), error: g('error-label', 'Try again') }; }
    _measure() { const fam = this.isConnected ? getComputedStyle(this).fontFamily : 'sans-serif'; ruler = ruler || document.createElement('canvas').getContext('2d'); if (!ruler) return null; return s => { ruler.font = `600 ${FS}px ${fam || 'sans-serif'}`; return ruler.measureText(s).width; }; }
    _relabel() { this.scene.setLabels(this._labels(), this._measure()); this._size(); this._aria(); this.scene.paint(); this._ringFit(true); this._wake(); }
    _size() { this._css.textContent = `:host{aspect-ratio:${f2(this.scene.W)}/${VH}}`; } // give it a height and the width follows
    _ringFit(size) { // hugs the button while it changes shape
      if (size || !this._bx) { const b = this.getBoundingClientRect(); this._bx = { width: b.width, height: b.height }; } const b = this._bx, s = Math.min(b.width / this.scene.W, b.height / VH) || 1, w = this.scene.w * s + 8; if (!size && Math.abs(w - this._rw) < 0.2) return; this._rw = w; const hh = BH * s + 8, k = this._ring.style; k.width = f2(w) + 'px'; k.height = f2(hh) + 'px'; k.left = f2((b.width - w) / 2) + 'px'; k.top = f2((b.height - hh) / 2) + 'px'; }
    _off() { return this.hasAttribute('disabled'); }
    _can() { return !this._off() && !this.scene.want && (this.scene.state === 'idle' || this.scene.state === 'error'); }
    _start() {
      const job = ++this._job, done = s => { if (job === this._job) { this._job++; this._go(s); } }, wait = p => { Promise.resolve(p).then(() => done('sent'), () => done('error')); }; // the first answer counts
      this._go('sending'); this.dispatchEvent(new CustomEvent('send', { detail: { wait }, bubbles: true }));
    }
    _go(s) {
      const hidden = this._connected && (!this._visible || document.hidden), jump = !(this._connected && this._ran) || hidden; // nobody is looking: change at once, so the result still lands
      if (jump && s === this.scene.state) return; if (this.scene.setState(s, jump)) { if (jump) this.scene.paint(); this._sync(); } this._wake();
    }
    _arm() { clearTimeout(this._timer); const ms = this.hasAttribute('reset-after') ? parseFloat(this.getAttribute('reset-after')) || 0 : 2600; if (this._connected && this.scene.state === 'sent' && ms > 0) this._timer = setTimeout(() => this.reset(), ms); }
    _sync() { // the scene may take a moment to change; the attribute, the voice and the event follow what is on screen
      const s = this.scene.state; if (s === this._state) return; this._state = s;
      this._own = true; this.setAttribute('state', s); this._own = false; this._aria();
      if (this._connected && s !== 'idle') announce(this._name(s));
      this.dispatchEvent(new CustomEvent('statechange', { detail: { state: s }, bubbles: true }));
      this._arm();
    }
    _name(s) { return this.scene.labels[s] || { idle: 'Send', sending: 'Sending', sent: 'Sent', error: 'Not sent. Try again' }[s]; }
    _aria() {
      const s = this.scene.state, S = (k, v) => { if (this.getAttribute(k) !== v) this.setAttribute(k, v); };
      const own = this.getAttribute('aria-label'); S('role', 'button'); if (own == null || own === this._al || s !== 'idle' && this._mine) { if (own != null && own !== this._al) this._mine = own; S('aria-label', this._al = s === 'idle' && this._mine || this._name(s)); } else if (own !== this._mine) this._mine = own; S('aria-busy', String(s === 'sending')); if (this._off() || s === 'sending' || s === 'sent') S('aria-disabled', 'true'); else this.removeAttribute('aria-disabled');
      if (this._off()) { if (this.getAttribute('tabindex') === '0') this.removeAttribute('tabindex'); } else if (!this.hasAttribute('tabindex')) S('tabindex', '0');
    }
    _evts() { return [['pointerdown', this._down], ['pointerup', this._up], ['pointercancel', this._leave], ['pointerenter', this._enterP], ['pointerleave', this._leave], ['click', this._click], ['keydown', this._key], ['keyup', this._keyUp], ['blur', this._up]]; }
    connectedCallback() {
      for (const [n, f] of this._evts()) this.addEventListener(n, f);
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('ResizeObserver' in window) { this._ro = new ResizeObserver(() => this._ringFit(true)); this._ro.observe(this); }
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._relabel(); this._arm(); // now the inherited font is known; measure again once web fonts have loaded
      if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { if (this._connected) this._relabel(); });
    }
    disconnectedCallback() {
      this._connected = false; this._stop(); clearTimeout(this._timer);
      for (const [n, f] of this._evts()) this.removeEventListener(n, f);
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis);
      if (this._ro) { this._ro.disconnect(); this._ro = null; } if (this._io) { this._io.disconnect(); this._io = null; }
      this.scene.setHover(false); this.scene.setPress(false);
    }
    attributeChangedCallback(n, o, v) {
      if (o === v) return;
      if (n === 'state') { if (!this._own) { this._job++; this._go(STATES.includes(v) ? v : 'idle'); } }
      else if (n === 'disabled') { this.scene.setHover(false); this.scene.setPress(false); if (this._connected) this._aria(); this._wake(); }
      else this._relabel();
    }
    get state() { return this.scene.state; }
    set state(s) { if (STATES.includes(s)) { this._job++; this._go(s); } }
    send() { if (this._can()) this._start(); }
    sent() { this._job++; this._go('sent'); }
    fail() { this._job++; this._go('error'); }
    reset() { this._job++; this._go('idle'); }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) {
      this._raf = 0; this._ran = true; const dt = (now - this._last) / 1000; this._last = now;
      this.scene.update(dt); this.scene.paint(); this._ringFit(); this._sync();
      if (!this.scene.busy) return; // at rest: nothing runs until the next touch
      this._raf = requestAnimationFrame(this._frame);
    }
  }
  PlaneSendElement.Scene = Scene;
  root.PlaneSend = PlaneSendElement;
  if (!customElements.get('plane-send')) customElements.define('plane-send', PlaneSendElement);
})(typeof window !== 'undefined' ? window : globalThis);
