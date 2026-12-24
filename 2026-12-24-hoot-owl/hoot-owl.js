/*!
 * <hoot-owl> — a little owl character on a branch, drawn as live SVG with spring physics. No dependencies, one file.
 *
 *   <script src="hoot-owl.js"></script>
 *   <hoot-owl theme="slate" style="width:240px;height:240px"></hoot-owl>
 *
 * States (like a Rive state machine):
 *   idle  -> watch (pointer moves: head and eyes follow it)
 *         -> hoot  (tap the owl: beak opens, feathers puff, sound rings)
 *         -> flap  (double tap or el.flap(): wings beat, a small hop, feathers drift down)
 *   no input for `doze-after` seconds -> doze (eyes close, head droops; one eye peeks when the pointer comes near)
 *   any tap wakes it with a start.
 * Attributes: theme="slate|snowy|ember", doze-after="10" (seconds, 0 = never), track="self|window", interactive="false"
 * Methods:    el.hoot(), el.flap(), el.doze(), el.wake(), el.lookAt(x, y)   (x, y from -1 to 1, 0 = straight ahead)
 * Events:     "statechange" (detail.state = idle | watch | hoot | flap | doze), "tap"
 * Background is transparent, so it sits on any app surface. Honours prefers-reduced-motion.
 * The scene engine (HootOwl.Scene) also runs in Node and returns SVG markup, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const approach = (c, t, r, dt) => c + (t - c) * (1 - Math.exp(-r * dt));
  const f2 = x => Math.round(x * 100) / 100;
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  const THEMES = {
    slate: { body: '#4B5D8A', bodyHi: '#5F74A6', shade: '#3A4870', belly: '#8FA3D1', mark: '#5F74A6', disc: '#F4E9D8', discRim: '#D9C8AE', iris: '#F6B73C', pupil: '#1D1B2E', beak: '#F08A3E', beakDk: '#C9652A', feet: '#F08A3E', branch: '#6B4A3A', branchHi: '#86604C', leaf: '#7FB48A', leaf2: '#5E9670', ring: '#8FA3D1' },
    snowy: { body: '#E9ECF1', bodyHi: '#FFFFFF', shade: '#C9CFDA', belly: '#FFFFFF', mark: '#AEB7C6', disc: '#FFFFFF', discRim: '#D7DCE5', iris: '#FFCB3D', pupil: '#1F2230', beak: '#3A3D4A', beakDk: '#23252F', feet: '#B9BFCC', branch: '#5E5149', branchHi: '#78685E', leaf: '#8FB7A6', leaf2: '#6E9A88', ring: '#9AA6BC' },
    ember: { body: '#8A5236', bodyHi: '#A5664A', shade: '#6C3E28', belly: '#E8B98A', mark: '#B57A50', disc: '#F6E3C8', discRim: '#DDBE98', iris: '#FF9A2E', pupil: '#24160F', beak: '#3B2A22', beakDk: '#22170F', feet: '#D59A5A', branch: '#4D3A30', branchHi: '#665044', leaf: '#C9A24A', leaf2: '#A8822F', ring: '#E0A15E' },
  };
  const STATES = ['idle', 'watch', 'hoot', 'flap', 'doze'];

  // ---- tiny retained tree: the same nodes serialize to a string (Node) or mount as live SVG (browser) ----
  function h(tag, a = {}, kids = []) { return { tag, a: Object.assign({}, a), kids, el: null }; }
  function set(n, k, v) {
    if (typeof v === 'number') v = f2(v);
    if (n.a[k] === v) return; n.a[k] = v;
    if (n.el) n.el.setAttribute(k, v);
  }
  function toStr(n) {
    const attrs = Object.entries(n.a).map(([k, v]) => ` ${k}="${v}"`).join('');
    return n.kids.length ? `<${n.tag}${attrs}>${n.kids.map(toStr).join('')}</${n.tag}>` : `<${n.tag}${attrs}/>`;
  }
  function mount(n, doc) {
    const el = doc.createElementNS('http://www.w3.org/2000/svg', n.tag);
    for (const [k, v] of Object.entries(n.a)) el.setAttribute(k, v);
    n.kids.forEach(k => el.appendChild(mount(k, doc)));
    n.el = el; return el;
  }

  // A damped spring, integrated in small fixed steps so it stays stable at any frame rate.
  function spring(s, target, k, c, dt) {
    let left = Math.min(dt, 0.1);
    while (left > 1e-6) { const h = Math.min(left, 1 / 240); s.v += (k * (target - s.x) - c * s.v) * h; s.x += s.v * h; left -= h; }
    return s.x;
  }
  const S = (x = 0) => ({ x, v: 0 });

  // Eyelid shape inside an eye of radius r at (cx, cy): k = 0 open, 1 closed. Lower edge curves like a lid.
  function lidPath(cx, cy, r, k) {
    const top = cy - r - 2, edge = cy - r + 2 * r * clamp(k, 0, 1) * 1.04, sag = 5 * (1 - Math.abs(k - 0.5) * 2) + 2;
    return `M${f2(cx - r - 2)} ${f2(top)} H${f2(cx + r + 2)} V${f2(edge)} Q${f2(cx)} ${f2(edge + sag)} ${f2(cx - r - 2)} ${f2(edge)} Z`;
  }

  class Scene {
    constructor(opts = {}) {
      this.theme = THEMES[opts.theme] ? opts.theme : 'slate';
      this.dozeAfter = opts.dozeAfter ?? 10;
      this.reduced = !!opts.reduced;
      this.rand = rng(opts.seed ?? 11);
      this.t = 0; this.idleFor = 0; this.state = 'idle'; this.changed = false;
      this.look = { x: S(), y: S() };       // where the eyes and head point, -1..1
      this.lookTarget = [0, 0]; this.ptr = null; this.ptrNear = 0;
      this.tilt = S(); this.bodyY = S(); this.sq = S(); this.puff = S();
      this.wingL = S(); this.wingR = S(); this.branch = S();
      this.beak = 0; this.hootT = -1; this.flapT = -1; this.startle = 0;
      this.lids = [0, 0]; this.blinkT = -1; this.nextBlink = 1.6; this.doubleBlink = false;
      this.dozeK = 0; this.peek = 0; this.peekT = -1; this.peekCool = 0;
      this.rings = []; this.feathers = [];
      this._build();
    }
    // ---------- input ----------
    setPointer(x, y) { // x, y from -1 to 1 relative to the owl's face (may go past)
      this.ptr = [x, y]; this.lookTarget = [clamp(x, -1.4, 1.4), clamp(y, -1.2, 1.2)];
      if (this.state === 'doze') this._maybePeek(); else this._poke();
    }
    clearPointer() { this.ptr = null; this.lookTarget = [0, 0]; }
    lookAt(x, y) { this.lookTarget = [clamp(x, -1.4, 1.4), clamp(y, -1.2, 1.2)]; if (this.state !== 'doze') this._poke(); }
    tap() { if (this.state === 'doze') { this.wake(true); return; } const now = this.t; if (this._lastTap != null && now - this._lastTap < 0.35) { this._lastTap = null; this.flap(); } else { this._lastTap = now; this.hoot(); } }
    hoot() {
      if (this.state === 'doze') this.wake(true);
      this.hootT = 0; this.sq.v -= this.reduced ? 1.5 : 5; this.puff.v += this.reduced ? 1 : 4;
      if (!this.reduced) for (let i = 0; i < 3 && this.rings.length < 6; i++) this.rings.push({ age: -i * 0.16 });
      this._set('hoot'); this.idleFor = 0;
    }
    flap() {
      if (this.state === 'doze') this.wake(true);
      this.flapT = 0; this.idleFor = 0; this._set('flap');
      if (!this.reduced) { this.bodyY.v -= 70; this.sq.v += 4; for (let i = 0; i < 2 && this.feathers.length < 6; i++) { const side = i ? 1 : -1; this.feathers.push({ age: 0, x: 100 + side * (40 + this.rand() * 8), y: 122 + this.rand() * 12, spin: this.rand() * TAU, side }); } }
    }
    doze() { this.idleFor = Math.max(this.idleFor, this.dozeAfter || 1e9); this._set('doze'); }
    wake(startled) { if (this.state !== 'doze' && !startled) return; this.idleFor = 0; if (startled) { this.startle = 1; this.puff.v += 6; this.tilt.v += 40; } this.nextBlink = Math.max(this.nextBlink, 0.9); this._set(this.ptr ? 'watch' : 'idle'); }
    _poke() { this.idleFor = 0; if (this.state === 'idle' && this.ptr) this._set('watch'); }
    _maybePeek() { if (this.peekT < 0 && this.peekCool <= 0) { this.peekT = 0; this.peekCool = 3.2; } }
    _set(s) { if (s !== this.state) { this.state = s; this.changed = true; } }

    // ---------- simulation ----------
    update(dt) {
      dt = clamp(dt, 0, 0.1); this.t += dt; this.idleFor += dt;
      const red = this.reduced, r = this.rand;
      // state flow
      if (this.state === 'hoot' && this.hootT > 0.9) this._set(this.ptr ? 'watch' : 'idle');
      if (this.state === 'flap' && this.flapT > 1.2) this._set(this.ptr ? 'watch' : 'idle');
      if ((this.state === 'idle' || this.state === 'watch') && this.dozeAfter > 0 && this.idleFor > this.dozeAfter) this._set('doze');
      if (this.state === 'watch' && !this.ptr) this._set('idle');
      const dozing = this.state === 'doze';
      this.dozeK = approach(this.dozeK, dozing ? 1 : 0, dozing ? 1.4 : 7, dt);

      // look: idle glances around now and then; dozing faces forward
      let [tx, ty] = this.lookTarget;
      if (!this.ptr && this.state !== 'flap') { const g = Math.sin(this.t * 0.37) * Math.sin(this.t * 0.23 + 1.3); tx += red ? 0 : g * 0.55; ty += red ? 0 : Math.sin(this.t * 0.29 + 2) * 0.12; }
      const pk = this._peek || 0; tx *= 1 - this.dozeK * (1 - pk * 0.7); ty = lerp(ty, 0.35, this.dozeK * (1 - pk * 0.5));
      spring(this.look.x, tx, 90, 15, dt); spring(this.look.y, ty, 90, 15, dt);
      // head tilt follows the look with a little overshoot; dozing droops to one side
      spring(this.tilt, this.look.x.x * 9 + this.dozeK * 7 + (red ? 0 : Math.sin(this.t * 0.8) * 1.2 * (1 - this.dozeK)), 120, 11, dt);
      // breathing and squash
      const breath = red ? 0 : Math.sin(this.t * lerp(2.3, 1.1, this.dozeK)) * lerp(0.012, 0.03, this.dozeK);
      spring(this.sq, breath, 260, 13, dt);
      spring(this.puff, 0, 120, 10, dt);
      spring(this.bodyY, 0, 260, 16, dt); if (this.bodyY.x > 0) { this.bodyY.x = 0; this.bodyY.v *= -0.2; }
      // wings: rest against the body, beat during a flap, lift a little on hoot
      this.flapT >= 0 && (this.flapT += dt); this.hootT >= 0 && (this.hootT += dt);
      const beating = this.flapT >= 0 && this.flapT < 0.95 ? Math.sin(this.flapT * 26) * 0.5 + 0.5 : 0;
      const env = this.flapT >= 0 ? Math.max(0, 1 - this.flapT / 1.0) : 0;
      const wt = (red ? 0.15 : 1) * (beating * 52 * env + env * 10) + (this.hootT >= 0 && this.hootT < 0.5 ? 6 : 0);
      spring(this.wingL, wt, 520, 18, dt); spring(this.wingR, wt, 520, 18, dt);
      spring(this.branch, -this.bodyY.v * 0.004 + this.sq.x * 6, 90, 6, dt);
      // beak opens for a hoot ("hoo-hoo": two pulses)
      const ht = this.hootT;
      const beakT = ht >= 0 && ht < 0.75 ? Math.max(0, Math.sin(clamp(ht / 0.32, 0, 1) * Math.PI), ht > 0.36 ? Math.sin(clamp((ht - 0.36) / 0.32, 0, 1) * Math.PI) * 0.8 : 0) : 0;
      this.beak = approach(this.beak, beakT, 40, dt);
      // blinking (not while dozing)
      this.nextBlink -= dt;
      if (!dozing && this.blinkT < 0 && this.nextBlink <= 0) { this.blinkT = 0; this.doubleBlink = r() < 0.25; this.nextBlink = 2.4 + r() * 3.2; }
      let blink = 0;
      if (this.blinkT >= 0) { this.blinkT += dt; const d = 0.16; blink = Math.sin(clamp(this.blinkT / d, 0, 1) * Math.PI); if (this.doubleBlink && this.blinkT > d && this.blinkT < d * 2.2) blink = Math.sin(clamp((this.blinkT - d * 1.2) / d, 0, 1) * Math.PI); if (this.blinkT > (this.doubleBlink ? d * 2.2 : d)) this.blinkT = -1; }
      // peeking one eye while dozing
      this.peekCool -= dt;
      let peek = dozing ? 0 : approach(this._peek || 0, 0, 4, dt); if (dozing && this.peekT >= 0) { this.peekT += dt; const p = this.peekT; peek = p < 0.25 ? p / 0.25 : p < 1.3 ? 1 : Math.max(0, 1 - (p - 1.3) / 0.35); if (p > 1.65) this.peekT = -1; }
      if (!dozing) this.peekT = -1; this._peek = peek; // on waking mid-peek the open eye eases, it does not snap shut
      this.startle = approach(this.startle, 0, 3, dt);
      this.startleS = approach(this.startleS || 0, this.startle, 25, dt); // eased, so the eyes widen in a few frames rather than one
      const lidBase = this.dozeK * 1.02 - this.startleS * 0.3, happyT = this.hootT >= 0 && this.hootT < 0.8 ? 0.45 * Math.sin(clamp(this.hootT / 0.8, 0, 1) * Math.PI) : 0;
      const happy = this.happy = approach(this.happy || 0, happyT, 25, dt);
      this.lids[0] = clamp(Math.max(lidBase, blink, happy), 0, 1);
      this.lids[1] = clamp(Math.max(lidBase - peek * 0.62, blink, happy), 0, 1);
      // sound rings and feathers
      this.rings.forEach(g => (g.age += dt)); this.rings = this.rings.filter(g => g.age < 1.1);
      this.feathers.forEach(f => (f.age += dt)); this.feathers = this.feathers.filter(f => f.age < 2.6);
    }
    get busy() { return this.rings.length || this.feathers.length || this.flapT >= 0 && this.flapT < 1.3 || this.hootT >= 0 && this.hootT < 1 || this.blinkT >= 0 || this.peekT >= 0 || this.startle > 0.01 || this._peek > 0.01 || Math.abs(this.beak) > 0.01 || Math.abs(this.dozeK - (this.state === 'doze' ? 1 : 0)) > 0.002 || Math.abs(this.look.x.v) + Math.abs(this.look.y.v) + Math.abs(this.tilt.v) + Math.abs(this.puff.v) > 0.01; }

    // ---------- drawing ----------
    _build() {
      const T = THEMES[this.theme], g = (a, k) => h('g', a, k);
      const r = this.r = {};
      // branch with two leaves; it bends a little when the owl lands
      r.branch = h('path', { fill: T.branch });
      r.branchHi = h('path', { fill: 'none', stroke: T.branchHi, 'stroke-width': 1.6, 'stroke-linecap': 'round', opacity: 0.8 });
      r.leaf1 = h('path', { fill: T.leaf, d: 'M0 0 C6 -9 18 -10 26 -4 C18 2 6 3 0 0 Z' });
      r.leaf2 = h('path', { fill: T.leaf2, d: 'M0 0 C5 -8 15 -9 22 -3 C15 2 5 3 0 0 Z' });
      r.leafG1 = g({}, [r.leaf1]); r.leafG2 = g({}, [r.leaf2]);
      // feet
      const foot = x => h('path', { fill: T.feet, d: `M${x - 8} 170 q2 -6 8 -6 q6 0 8 6 q-2 4 -3.4 0 q-2 4 -4.6 0 q-2 4 -4.6 0 q-1.4 4 -3.4 0 Z` });
      r.feet = g({}, [foot(88), foot(112)]);
      // wings (drawn behind the body, hinged at the shoulders)
      r.wingL = h('path', { fill: T.shade, d: 'M0 0 C-14 6 -20 26 -14 50 C-10 60 -2 62 4 54 C8 36 8 14 0 0 Z' });
      r.wingR = h('path', { fill: T.shade, d: 'M0 0 C14 6 20 26 14 50 C10 60 2 62 -4 54 C-8 36 -8 14 0 0 Z' });
      r.wingLG = g({}, [r.wingL]); r.wingRG = g({}, [r.wingR]);
      // body, belly and chevron marks
      r.body = h('path', { fill: T.body, d: 'M100 66 C138 66 150 102 148 130 C146 156 128 170 100 170 C72 170 54 156 52 130 C50 102 62 66 100 66 Z' });
      r.bodyHi = h('path', { fill: T.bodyHi, opacity: 0.55, d: 'M70 96 C74 80 86 72 98 71 C84 80 76 92 74 112 Z' });
      r.belly = h('ellipse', { cx: 100, cy: 136, rx: 31, ry: 30, fill: T.belly });
      const marks = [];
      [[90, 124], [110, 124], [80, 138], [100, 138], [120, 138], [90, 152], [110, 152]].forEach(([x, y]) => marks.push(h('path', { d: `M${x - 4} ${y - 2} Q${x} ${y + 3} ${x + 4} ${y - 2}`, fill: 'none', stroke: T.mark, 'stroke-width': 2, 'stroke-linecap': 'round' })));
      r.marks = g({}, marks);
      // head: tufts, round head, facial disc, eyes with lids, beak
      r.head = h('path', { fill: T.body, d: 'M60 76 C58 58 66 46 70 38 C76 46 82 50 88 50 C96 48 104 48 112 50 C118 50 124 46 130 38 C134 46 142 58 140 76 C140 100 124 112 100 112 C76 112 60 100 60 76 Z' });
      r.tufts = h('path', { fill: T.shade, opacity: 0.6, d: 'M70 38 C72 46 76 50 82 52 L76 54 C72 50 70 44 70 38 Z M130 38 C128 46 124 50 118 52 L124 54 C128 50 130 44 130 38 Z' });
      r.disc = h('path', { fill: T.disc, stroke: T.discRim, 'stroke-width': 1.5, d: 'M100 66 C94 56 84 54 78 55 C64 57 58 70 60 82 C62 96 74 104 86 102 C92 101 97 98 100 94 C103 98 108 101 114 102 C126 104 138 96 140 82 C142 70 136 57 122 55 C116 54 106 56 100 66 Z' });
      const eye = (cx, i) => {
        const clip = h('clipPath', { id: `ho-eye${i}` }, [h('circle', { cx, cy: 80, r: 14 })]);
        const iris = h('circle', { cx, cy: 80, r: 14, fill: T.iris });
        const ring = h('circle', { cx, cy: 80, r: 14, fill: 'none', stroke: T.pupil, 'stroke-width': 1.4, opacity: 0.35 });
        const pupil = h('circle', { cx, cy: 80, r: 7.2, fill: T.pupil });
        const spark = h('circle', { cx, cy: 80, r: 2.4, fill: '#FFFFFF', opacity: 0.95 });
        const lid = h('path', { fill: T.body, d: lidPath(cx, 80, 14, 0) });
        const lash = h('path', { fill: 'none', stroke: T.shade, 'stroke-width': 1.6, 'stroke-linecap': 'round', d: '' });
        return { clip, pupil, spark, lid, lash, cx, node: g({}, [iris, pupil, spark, g({ 'clip-path': `url(#ho-eye${i})` }, [lid]), ring, lash]) };
      };
      r.eyes = [eye(82, 0), eye(118, 1)];
      r.beakTop = h('path', { fill: T.beak, d: 'M93 92 Q100 88 107 92 Q103 98 100 103 Q97 98 93 92 Z' });
      r.beakLow = h('path', { fill: T.beakDk, d: 'M95 96 Q100 98 105 96 Q102 101 100 104 Q98 101 95 96 Z' });
      r.beakLowG = g({}, [r.beakLow]);
      r.headG = g({}, [r.head, r.tufts, r.disc, ...r.eyes.map(e => e.node), r.beakLowG, r.beakTop]);
      r.rings = g({ fill: 'none', stroke: T.ring, 'stroke-width': 2.2, 'stroke-linecap': 'round' }, [0, 1, 2, 3, 4, 5].map(() => h('path', { d: '', opacity: 0 })));
      r.feathers = g({}, [0, 1, 2, 3, 4, 5].map(() => h('path', { fill: T.mark, stroke: T.shade, 'stroke-width': 0.8, d: 'M0 -6 C3 -3 3 3 0 7 C-3 3 -3 -3 0 -6 Z', opacity: 0 })));
      r.bodyG = g({}, [r.wingLG, r.wingRG, r.body, r.bodyHi, r.belly, r.marks, r.headG]);
      r.owl = g({}, [r.bodyG, r.feet]);
      this.root = h('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 200 200', preserveAspectRatio: 'xMidYMid meet', width: '100%', height: '100%' },
        [h('defs', {}, r.eyes.map(e => e.clip)), r.branch, r.branchHi, r.leafG1, r.leafG2, r.owl, r.rings, r.feathers]);
    }
    paint() {
      const r = this.r, red = this.reduced;
      // branch bends with the landing
      const b = this.branch.x * 3, sway = red ? 0 : Math.sin(this.t * 0.9) * 0.6;
      // tapered with rounded ends, so it reads as a finished twig in wide boxes too
      set(r.branch, 'd', `M8 ${f2(172.5 + sway)} Q100 ${f2(165 + b)} 192 ${f2(171 - sway)} A3 3 0 0 1 192 ${f2(177 - sway)} Q100 ${f2(176.5 + b)} 8 ${f2(178.5 + sway)} A3 3 0 0 1 8 ${f2(172.5 + sway)} Z`);
      set(r.branchHi, 'd', `M16 ${f2(173.6 + sway)} Q100 ${f2(167 + b)} 184 ${f2(172.2 - sway)}`);
      set(r.leafG1, 'transform', `translate(30 ${f2(173 + sway)}) rotate(${f2(-28 + sway * 6 + b * 2)})`);
      set(r.leafG2, 'transform', `translate(168 ${f2(171 - sway)}) rotate(${f2(-150 - sway * 6 - b * 2)})`);
      // body: squash about the feet, hop, puff
      const sq = this.sq.x, puff = Math.max(-0.05, this.puff.x * 0.04), y = this.bodyY.x * 0.1;
      const sx = 1 - sq * 0.6 + puff, sy = 1 + sq + puff * 0.6;
      const sw = red ? 0 : Math.sin(this.t * 1.3) * 0.8 * (1 - this.dozeK);
      set(r.owl, 'transform', `translate(0 ${f2(y + b * 0.6)})`);
      set(r.bodyG, 'transform', `translate(100 168) rotate(${f2(sw)}) scale(${f2(sx)} ${f2(sy)}) translate(-100 -168)`);
      set(r.wingLG, 'transform', `translate(57 98) rotate(${f2(this.wingL.x)})`);
      set(r.wingRG, 'transform', `translate(143 98) rotate(${f2(-this.wingR.x)})`);
      // head turns toward the look direction
      const lx = this.look.x.x, ly = this.look.y.x;
      set(r.headG, 'transform', `translate(${f2(lx * 4)} ${f2(ly * 2.5 + this.dozeK * 3)}) rotate(${f2(this.tilt.x)} 100 104)`);
      r.eyes.forEach((e, i) => {
        const px = e.cx + clamp(lx, -1.2, 1.2) * 5.5 + (i ? -1 : 1) * Math.max(0, -Math.abs(lx) + 0.2) * 0.8, py = 80 + clamp(ly, -1, 1) * 4.5;
        const dil = 7.2 + (this.startleS || 0) * 2 - this.beak * 1.2;
        set(e.pupil, 'cx', px); set(e.pupil, 'cy', py); set(e.pupil, 'r', dil);
        set(e.spark, 'cx', px - 2.6); set(e.spark, 'cy', py - 2.8);
        const k = this.lids[i];
        set(e.lid, 'd', lidPath(e.cx, 80, 14, k));
        // closed-eye crease: rides the lid edge down and settles inside the eye, fading in as the lid closes
        const ly2 = Math.min(80 - 14 + 28 * k * 1.04, 83);
        set(e.lash, 'd', k > 0.7 ? `M${e.cx - 10} ${f2(ly2)} Q${e.cx} ${f2(ly2 + 6)} ${e.cx + 10} ${f2(ly2)}` : '');
        set(e.lash, 'opacity', f2(clamp((k - 0.7) / 0.22, 0, 1)));
      });
      set(r.beakLowG, 'transform', `translate(0 ${f2(this.beak * 4.5)})`);
      // sound rings rise from the beak
      r.rings.kids.forEach((p, i) => {
        const g = this.rings[i]; if (!g || g.age < 0) { set(p, 'opacity', 0); return; }
        // a pair of arcs either side of the head, spreading outward (kept clear of the face)
        const a = g.age / 1.1, rad = 46 + a * 26, cy = 82, sp = 0.42 + a * 0.08, dx = rad * Math.cos(sp), dy = rad * Math.sin(sp);
        set(p, 'd', `M${f2(100 - dx)} ${f2(cy - dy)} A${f2(rad)} ${f2(rad)} 0 0 0 ${f2(100 - dx)} ${f2(cy + dy)} M${f2(100 + dx)} ${f2(cy - dy)} A${f2(rad)} ${f2(rad)} 0 0 1 ${f2(100 + dx)} ${f2(cy + dy)}`);
        set(p, 'opacity', f2(Math.sin(Math.PI * a) * 0.75)); set(p, 'transform', `translate(${f2(lx * 4)} ${f2(this.dozeK * 3)})`);
      });
      r.feathers.kids.forEach((p, i) => {
        const f = this.feathers[i]; if (!f) { set(p, 'opacity', 0); return; }
        const a = f.age, x = f.x + f.side * (a * 14 + Math.sin(a * 3.2 + f.spin) * 9), yy = f.y + a * 26 + Math.min(a, 0.3) * -20;
        set(p, 'transform', `translate(${f2(x)} ${f2(yy)}) rotate(${f2(Math.sin(a * 3.2 + f.spin) * 40)})`);
        set(p, 'opacity', f2(clamp(a / 0.15, 0, 1) * clamp((2.6 - a) / 0.6, 0, 1) * 0.9));
      });
      return this.root;
    }
    svg() { return toStr(this.paint()); }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene, THEMES, STATES };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  class HootOwlElement extends HTMLElement {
    static get observedAttributes() { return ['theme', 'doze-after', 'track', 'interactive']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:200px;height:200px;touch-action:manipulation;-webkit-tap-highlight-color:transparent;user-select:none}svg{position:absolute;inset:0;display:block;overflow:visible}</style>';
      this._make(this.getAttribute('theme'));
      this._raf = 0; this._visible = true;
      this._frame = this._frame.bind(this);
      this._move = e => {
        if (!this._on()) return;
        const b = this._face(); const x = (e.clientX - b.x) / b.s, y = (e.clientY - b.y) / b.s;
        this.scene.setPointer(x, y); this._wake();
      };
      this._leave = () => { this.scene.clearPointer(); this._wake(); };
      this._down = e => { if (!this._on()) return; this.scene.tap(); this.dispatchEvent(new CustomEvent('tap', { bubbles: true })); this._wake(); };
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _make(theme) {
      const old = this.scene;
      this.scene = new Scene({ theme: theme || 'slate', reduced: reducedQ ? reducedQ.matches : false, dozeAfter: this._dozeAfter() });
      if (old) for (const k of Object.keys(old)) if (k !== 'r' && k !== 'root' && k !== 'theme') this.scene[k] = old[k]; // a theme switch keeps pose, clock and particles
      const svg = mount(this.scene.paint(), document), prev = this.shadowRoot.querySelector('svg');
      if (prev) prev.replaceWith(svg); else this.shadowRoot.appendChild(svg);
    }
    _dozeAfter() { const v = parseFloat(this.getAttribute('doze-after')); return Number.isFinite(v) ? Math.max(0, v) : 10; }
    _face() { // the face centre in page pixels, and the pixel size of one "look unit"
      const b = this.getBoundingClientRect(), s = Math.min(b.width, b.height);
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 - s * 0.1, s: Math.max(40, s * 0.55) };
    }
    connectedCallback() {
      if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
      if (!this.hasAttribute('aria-label')) this.setAttribute('aria-label', 'Animated owl on a branch');
      this._listen(true);
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._wake();
    }
    disconnectedCallback() {
      this._connected = false; this._stop(); this._listen(false);
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis);
      if (this._io) this._io.disconnect();
    }
    _listen(on) {
      const f = on ? 'addEventListener' : 'removeEventListener';
      const tgt = this.getAttribute('track') === 'window' ? window : this;
      if (on) this._tgt = tgt; const t = on ? tgt : this._tgt || this;
      t[f]('pointermove', this._move); if (t === this) this[f]('pointerleave', this._leave); else document.documentElement[f]('pointerleave', this._leave);
      this[f]('pointerdown', this._down);
    }
    attributeChangedCallback(n, o, v) {
      if (n === 'theme' && this.scene && (v || 'slate') !== this.scene.theme) this._make(v);
      if (n === 'doze-after' && this.scene) this.scene.dozeAfter = this._dozeAfter();
      if (n === 'track' && this._connected) { this._listen(false); this._listen(true); }
      this._wake();
    }
    get state() { return this.scene.state; }
    hoot() { this.scene.hoot(); this._wake(); }
    flap() { this.scene.flap(); this._wake(); }
    doze() { this.scene.doze(); this._wake(); }
    wake() { this.scene.wake(true); this._wake(); }
    lookAt(x, y) { this.scene.lookAt(x, y); this._wake(); }
    _on() { return this.getAttribute('interactive') !== 'false'; }
    _wake() { clearTimeout(this._idleTimer); if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; clearTimeout(this._idleTimer); }
    _frame(now) {
      this._raf = 0; const dt = (now - this._last) / 1000; this._last = now;
      const s = this.scene; s.update(dt);
      if (s.changed) { s.changed = false; this.dispatchEvent(new CustomEvent('statechange', { detail: { state: s.state }, bubbles: true })); }
      s.paint();
      if (s.reduced && !s.busy && s.state !== 'doze' && s.dozeAfter > 0 && s.idleFor < s.dozeAfter) { const t0 = now; this._idleTimer = setTimeout(() => { s.idleFor += (performance.now() - t0) / 1000; this._wake(); }, (s.dozeAfter - s.idleFor) * 1000 + 50); return; }
      if (s.reduced && !s.busy) return; // reduced motion: rest once nothing is changing
      this._raf = requestAnimationFrame(this._frame);
    }
  }
  HootOwlElement.Scene = Scene;
  root.HootOwl = HootOwlElement;
  if (!customElements.get('hoot-owl')) customElements.define('hoot-owl', HootOwlElement);
})(typeof window !== 'undefined' ? window : globalThis);
