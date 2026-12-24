/*!
 * <eclipse-switch> — a light/dark theme switch: the sun rolls across, squashes like jelly and turns into the moon,
 * clouds drift off and stars come out. Live SVG with spring physics. No dependencies, one file.
 *
 *   <script src="eclipse-switch.js"></script>
 *   <eclipse-switch label="Dark mode" style="width:96px;height:44px"></eclipse-switch>
 *
 * Click, tap or press Space/Enter to switch; drag the knob and let go on either side.
 * It is a real switch for assistive tech: role="switch", aria-checked, focusable, with a visible focus ring.
 * Attributes: checked (present = moon/dark), disabled, label="Dark mode"
 * Properties: el.checked
 * Methods:    el.toggle()
 * Events:     "change" (detail.checked) — fired when the person switches it (or el.click()), not when you set it in code
 * CSS:        --eclipse-focus-ring (focus ring colour)
 * Keeps its shape in any box (centred). Honours prefers-reduced-motion (a quick, plain slide; no twinkle or drift).
 * The scene engine (EclipseSwitch.Scene) also runs in Node and returns SVG markup, for video export.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const f2 = x => Math.round(x * 100) / 100;
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mixHex = (a, b, t) => { const x = hex(a), y = hex(b); return '#' + x.map((v, i) => Math.round(lerp(v, y[i], clamp(t, 0, 1))).toString(16).padStart(2, '0')).join(''); };
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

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

  // geometry (viewBox 0 0 120 56): track and knob
  const TX = 3, TY = 3, TW = 114, TH = 50, R = 17, X0 = TX + 25, X1 = TX + TW - 25, CY = TY + TH / 2;
  const WALL = 0.03; // how far (in travel) the knob may pass its rest spot before it squashes against the end of the track
  const DAY = { top: '#5AB2F2', bot: '#A8DBFF', rim: '#3C8FD0' }, NIGHT = { top: '#0B1236', bot: '#26306B', rim: '#2A3270' }, DUSK = '#F2A98C';
  const SUN = '#FFC93C', SUN_RIM = '#F3A712', MOON = '#E6E4F2', MOON_RIM = '#B9B6D3';
  const STARS = [[70, 15, 1.4], [84, 34, 1.1], [62, 36, 0.9], [96, 13, 1.0], [78, 22, 0.7], [104, 30, 1.2], [56, 20, 0.8], [91, 42, 0.7]].map(([x, y, s]) => [x - 44, y, s]); // stars sit on the left, away from the moon
  const CLOUDS = [[78, 36, 1.0], [96, 24, 0.75], [64, 44, 0.8]];
  let uid = 0;

  class Scene {
    constructor(opts = {}) {
      this.reduced = !!opts.reduced;
      this.checked = !!opts.checked;
      this.x = this.checked ? 1 : 0; this.v = 0;   // knob position 0..1 and velocity
      this.press = 0; this.pressT = 0; this.drag = null; this.t = 0;
      this.id = 'es' + (++uid);
      this._build();
    }
    setChecked(c) { this.checked = !!c; }
    jump(c) { this.checked = !!c; this.x = c ? 1 : 0; this.v = 0; }
    setPress(on) { this.pressT = on ? 1 : 0; }
    setDrag(x) { this.drag = x == null ? null : clamp(x, -0.08, 1.08); }
    update(dt) {
      dt = clamp(dt, 0, 0.1); this.t += dt;
      const red = this.reduced, target = this.drag != null ? this.drag : this.checked ? 1 : 0;
      const k = red ? 900 : this.drag != null ? 900 : 130, c = red ? 60 : this.drag != null ? 60 : 15.5; // a little overshoot (about 5%), unless reduced
      let left = dt;
      while (left > 1e-6) { const s = Math.min(left, 1 / 240); left -= s; this.v += (k * (target - this.x) - c * this.v) * s; this.x += this.v * s; this.press += (this.pressT - this.press) * (1 - Math.exp(-28 * s)); }
    }
    get busy() { return Math.abs(this.v) > 0.002 || Math.abs((this.drag != null ? this.drag : this.checked ? 1 : 0) - this.x) > 0.001 || Math.abs(this.press - this.pressT) > 0.01 || !this.reduced; }
    _build() {
      const id = this.id, r = this.r = {};
      r.g0 = h('stop', { offset: '0%', 'stop-color': DAY.top }); r.g1 = h('stop', { offset: '100%', 'stop-color': DAY.bot });
      const track = `M${TX + TH / 2} ${TY} H${TX + TW - TH / 2} A${TH / 2} ${TH / 2} 0 0 1 ${TX + TW - TH / 2} ${TY + TH} H${TX + TH / 2} A${TH / 2} ${TH / 2} 0 0 1 ${TX + TH / 2} ${TY} Z`;
      const defs = h('defs', {}, [
        h('linearGradient', { id: id + 'g', x1: 0, y1: 0, x2: 0, y2: 1 }, [r.g0, r.g1]),
        h('clipPath', { id: id + 'c' }, [h('path', { d: track })]),
        h('clipPath', { id: id + 'k' }, [h('circle', { cx: 0, cy: 0, r: R + 0.7 })]),
        h('radialGradient', { id: id + 'halo' }, [h('stop', { offset: '0%', 'stop-color': '#FFF4C2', 'stop-opacity': 0.9 }), h('stop', { offset: '100%', 'stop-color': '#FFF4C2', 'stop-opacity': 0 })]),
      ]);
      r.track = h('path', { d: track, fill: `url(#${id}g)` });
      r.rim = h('path', { d: track, fill: 'none', stroke: DAY.rim, 'stroke-width': 1.5, opacity: 0.55 });
      // clouds: puffs drawn as three circles and a base
      r.clouds = CLOUDS.map(([x, y, s]) => h('g', {}, [h('path', { fill: '#FFFFFF', d: `M${x - 12 * s} ${y} a${6 * s} ${6 * s} 0 0 1 ${7 * s} ${-6 * s} a${7.5 * s} ${7.5 * s} 0 0 1 ${13 * s} ${-1 * s} a${5.5 * s} ${5.5 * s} 0 0 1 ${5 * s} ${7 * s} Z` })]));
      r.stars = STARS.map(([x, y, s]) => h('path', { fill: '#FFF7D6', d: `M${x} ${y - 3 * s} Q${x + 0.6 * s} ${y - 0.6 * s} ${x + 3 * s} ${y} Q${x + 0.6 * s} ${y + 0.6 * s} ${x} ${y + 3 * s} Q${x - 0.6 * s} ${y + 0.6 * s} ${x - 3 * s} ${y} Q${x - 0.6 * s} ${y - 0.6 * s} ${x} ${y - 3 * s} Z`, opacity: 0 }));
      // the glow stays inside the track
      r.halo = h('circle', { cx: 0, cy: 0, r: R + 9, fill: `url(#${id}halo)`, opacity: 0.6 });
      r.scene = h('g', { 'clip-path': `url(#${id}c)` }, [...r.clouds, ...r.stars, r.halo]);
      // knob: rays and the sun; the moon slides across it like an eclipse (clipped to the knob), craters ride on the moon
      r.rays = h('g', {}, Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * TAU; return h('line', { x1: f2(Math.cos(a) * (R + 1.8)), y1: f2(Math.sin(a) * (R + 1.8)), x2: f2(Math.cos(a) * (R + 4)), y2: f2(Math.sin(a) * (R + 4)), stroke: SUN, 'stroke-width': 1.8, 'stroke-linecap': 'round' }); }));
      r.body = h('circle', { cx: 0, cy: 0, r: R, fill: SUN, stroke: SUN_RIM, 'stroke-width': 1.2 });
      r.craters = h('g', {}, [[-5, -4, 3.6], [5, 3.5, 2.7], [-1.5, 7.8, 1.9], [7, -6.8, 1.5]].map(([x, y, s]) => h('circle', { cx: x, cy: y, r: s, fill: MOON_RIM, opacity: 0.85 })));
      r.moon = h('g', { transform: `translate(${-2 * R - 2} 0)` }, [h('circle', { cx: 0, cy: 0, r: R, fill: MOON, stroke: MOON_RIM, 'stroke-width': 1.2 }), r.craters]);
      r.moonClip = h('g', { 'clip-path': `url(#${id}k)` }, [r.moon]);
      r.shine = h('ellipse', { cx: -5, cy: -6.8, rx: 6, ry: 3.8, fill: '#FFFFFF', opacity: 0.35, transform: 'rotate(-30)' });
      r.knobInner = h('g', {}, [r.rays, r.body]);
      r.shadow = h('ellipse', { cx: 0, cy: 0, rx: R, ry: R * 0.9, fill: '#000', opacity: 0.16 });
      r.knob = h('g', {}, [r.knobInner, r.moonClip, r.shine]);
      this.root = h('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 120 56', preserveAspectRatio: 'xMidYMid meet', width: '100%', height: '100%' },
        [defs, r.track, r.scene, r.rim, r.shadow, r.knob]);
    }
    paint() {
      const r = this.r, red = this.reduced, x = this.x, n = smooth(x); // n: how far into night we are
      set(r.g0, 'stop-color', mixHex(DAY.top, NIGHT.top, n)); // a warm dusk glow low in the track on the way through
      set(r.g1, 'stop-color', n < 0.5 ? mixHex(DAY.bot, DUSK, smooth(n * 2)) : mixHex(DUSK, NIGHT.bot, smooth(n * 2 - 1)));
      set(r.rim, 'stroke', mixHex(DAY.rim, NIGHT.rim, n));
      // clouds drift slowly by day and sink away at night
      r.clouds.forEach((g, i) => {
        const drift = red ? 0 : Math.sin(this.t * 0.35 + i * 2.1) * 2.5;
        set(g, 'transform', `translate(${f2(drift + n * 26 * (1 + i * 0.3))} ${f2(n * 18)})`); set(g, 'opacity', f2(1 - smooth(n * 1.6)));
      });
      // stars pop in one by one and twinkle
      r.stars.forEach((s, i) => {
        const k = smooth((n - 0.35 - i * 0.06) / 0.25), tw = red ? 1 : 0.65 + 0.35 * Math.sin(this.t * (1.6 + i * 0.37) + i * 1.7);
        const [sx, sy] = STARS[i];
        set(s, 'opacity', f2(k * tw)); set(s, 'transform', `translate(${sx} ${sy}) scale(${f2(0.4 + 0.6 * k)}) translate(${-sx} ${-sy})`);
      });
      // knob: travels, stretches with speed, squashes when pressed; past either end it squashes against the wall instead of leaving the track
      const px = clamp(x, -WALL, 1 + WALL), over = Math.abs(x - px), wall = Math.min(0.3, over * 2.6);
      const sp = red ? 0 : clamp(Math.abs(this.v) * 0.05, 0, 0.3);
      const sx = (1 + sp + this.press * 0.12) * (1 - wall), sy = (1 - sp * 0.6 - this.press * 0.06) * (1 + wall * 0.6);
      const cx = lerp(X0, X1, px) + (x < px ? -1 : 1) * R * wall; // keep the outer edge pinned to the wall while squashing
      const lean = red ? 0 : clamp(this.v * 2.2, -14, 14);
      set(r.knob, 'transform', `translate(${f2(cx)} ${CY}) scale(${f2(sx)} ${f2(sy)}) rotate(${f2(lean)})`);
      set(r.halo, 'transform', `translate(${f2(cx)} ${CY}) scale(${f2(sx)} ${f2(sy)})`);
      set(r.shadow, 'transform', `translate(${f2(cx + 1)} ${CY + 2.2}) scale(${f2(sx)} ${f2(sy)})`);
      const spin = red ? 0 : x * ((X1 - X0) / R) * (180 / Math.PI); // rolls without slipping
      set(r.knobInner, 'transform', `rotate(${f2(spin + (red ? 0 : this.t * 6 * (1 - n)))})`);
      set(r.moon, 'transform', `translate(${f2(-(1 - n) * (2 * R + 2))} 0) rotate(${f2(spin)})`); // the moon covers the sun from behind
      set(r.rays, 'opacity', f2(1 - smooth(n * 1.6))); set(r.halo, 'opacity', f2(0.6 * (1 - n) + 0.22 * n));
      return this.root;
    }
    svg() { return toStr(this.paint()); }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { Scene };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  class EclipseSwitchElement extends HTMLElement {
    static get observedAttributes() { return ['checked', 'disabled', 'label']; }
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:inline-block;position:relative;width:96px;height:44px;cursor:pointer;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;outline:none}:host([disabled]){cursor:default;opacity:.5}svg{position:absolute;inset:0;display:block;overflow:visible}.ring{pointer-events:none}.ring path{fill:none;stroke:var(--eclipse-focus-ring,#2F7FD1);opacity:0;transition:opacity .12s}:host(:focus-visible) .ring path{opacity:1}</style>';
      this.scene = new Scene({ checked: this.hasAttribute('checked'), reduced: reducedQ ? reducedQ.matches : false });
      this.shadowRoot.appendChild(mount(this.scene.paint(), document));
      // focus ring: drawn around the pill itself (not the host box), so it hugs the track in a square or tall box too
      this._ring = mount(h('svg', { class: 'ring', viewBox: '0 0 120 56', preserveAspectRatio: 'xMidYMid meet', width: '100%', height: '100%', 'aria-hidden': 'true' }, [h('path', {})]), document);
      this.shadowRoot.appendChild(this._ring);
      this._raf = 0; this._visible = true; this._p = null; this._ran = false; this._ptrUp = -1e9;
      this._frame = this._frame.bind(this);
      this._down = e => {
        if (this._off() || e.button > 0) return;
        this._p = { id: e.pointerId, x0: e.clientX, moved: false, start: this.scene.x };
        try { this.setPointerCapture(e.pointerId); } catch (_) { /* not capturable */ }
        this.scene.setPress(true); this._wake();
      };
      this._move = e => {
        const p = this._p; if (!p || e.pointerId !== p.id) return;
        const g = this._geom(), dx = e.clientX - p.x0;
        if (Math.abs(dx) > 4) p.moved = true;
        if (p.moved) { this.scene.setDrag(p.start + dx / g.travel); this._wake(); }
      };
      this._up = e => {
        const p = this._p; if (!p || e.pointerId !== p.id) return;
        this._p = null; this._ptrUp = performance.now(); this.scene.setPress(false);
        const sc = this.scene, next = p.moved ? sc.drag + clamp(sc.v, -8, 8) * 0.06 > 0.5 : !this.checked; // a quick flick counts too
        sc.setDrag(null); this._set(next, true); this._wake();
      };
      // a click with no pointer before it (screen readers, el.click()) still switches; real taps were handled on pointerup
      this._click = () => { if (this._off() || performance.now() - this._ptrUp < 600) return; this._set(!this.checked, true); this._wake(); };
      this._cancel = () => { if (!this._p) return; this._p = null; this.scene.setPress(false); this.scene.setDrag(null); this._wake(); };
      this._key = e => { if (this._off() || (e.key !== ' ' && e.key !== 'Enter')) return; e.preventDefault(); if (!e.repeat) { this._set(!this.checked, true); this._wake(); } };
      this._focus = () => this._ringFit();
      this._rm = () => { this.scene.reduced = reducedQ.matches; this._wake(); };
      this._vis = () => (document.hidden ? this._stop() : this._wake());
    }
    _geom() { // pixels the knob travels, given how the 120 x 56 drawing fits the box
      const b = this.getBoundingClientRect(), s = Math.min(b.width / 120, b.height / 56);
      return { s, travel: Math.max(1, (X1 - X0) * s) };
    }
    _ringFit() { // a 2px ring with a 2px gap outside the track, whatever the size
      const s = this._geom().s || 1, w = 2 / s, o = 0.75 + (2 + 1) / s, x = TX - o, y = TY - o, W = TW + 2 * o, H = TH + 2 * o, rr = H / 2;
      const p = this._ring.firstChild;
      p.setAttribute('d', `M${f2(x + rr)} ${f2(y)}H${f2(x + W - rr)}A${f2(rr)} ${f2(rr)} 0 0 1 ${f2(x + W - rr)} ${f2(y + H)}H${f2(x + rr)}A${f2(rr)} ${f2(rr)} 0 0 1 ${f2(x + rr)} ${f2(y)}Z`);
      p.setAttribute('stroke-width', f2(w));
    }
    connectedCallback() {
      this.setAttribute('role', 'switch');
      if (this._off()) this.removeAttribute('tabindex'); else if (!this.hasAttribute('tabindex')) this.setAttribute('tabindex', '0');
      this._aria();
      this.addEventListener('pointerdown', this._down); this.addEventListener('pointermove', this._move); this.addEventListener('pointerup', this._up);
      this.addEventListener('pointercancel', this._cancel); this.addEventListener('lostpointercapture', this._cancel); this.addEventListener('keydown', this._key);
      this.addEventListener('click', this._click); this.addEventListener('focus', this._focus);
      if (reducedQ && reducedQ.addEventListener) reducedQ.addEventListener('change', this._rm);
      document.addEventListener('visibilitychange', this._vis);
      if ('IntersectionObserver' in window) { this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; this._visible ? this._wake() : this._stop(); }); this._io.observe(this); }
      this._connected = true; this._wake();
    }
    disconnectedCallback() {
      this._connected = false; this._stop();
      this.removeEventListener('pointerdown', this._down); this.removeEventListener('pointermove', this._move); this.removeEventListener('pointerup', this._up);
      this.removeEventListener('pointercancel', this._cancel); this.removeEventListener('lostpointercapture', this._cancel); this.removeEventListener('keydown', this._key);
      this.removeEventListener('click', this._click); this.removeEventListener('focus', this._focus);
      if (reducedQ && reducedQ.removeEventListener) reducedQ.removeEventListener('change', this._rm);
      document.removeEventListener('visibilitychange', this._vis);
      if (this._io) { this._io.disconnect(); this._io = null; }
      this._cancel();
    }
    attributeChangedCallback(n, o, v) {
      if (n === 'checked') { const c = v !== null; if (c !== this.scene.checked) this._place(c); }
      if (n === 'disabled' && this._connected) { if (v !== null) { this.removeAttribute('tabindex'); this._cancel(); } else if (!this.hasAttribute('tabindex')) this.setAttribute('tabindex', '0'); }
      if (this._connected) this._aria();
      this._wake();
    }
    _aria() { this.setAttribute('aria-checked', String(this.scene.checked)); this.setAttribute('aria-label', this.getAttribute('label') || 'Dark mode'); if (this._off()) this.setAttribute('aria-disabled', 'true'); else this.removeAttribute('aria-disabled'); }
    _off() { return this.hasAttribute('disabled'); }
    _set(c, user) {
      const changed = c !== this.checked;
      if (user) this.scene.setChecked(c); else this._place(c);
      this.toggleAttribute('checked', c); this._aria();
      if (changed && user) this.dispatchEvent(new CustomEvent('change', { detail: { checked: c }, bubbles: true }));
    }
    _place(c) { // animate, unless nobody has seen it yet (set before it was shown): then start in place
      if (this._connected && this._ran) this.scene.setChecked(c); else { this.scene.jump(c); this.scene.paint(); }
    }
    get checked() { return this.scene.checked; }
    set checked(v) { this._set(!!v, false); this._wake(); }
    toggle() { this._set(!this.checked, false); this._wake(); }
    _wake() { if (this._connected && this._visible && !this._raf && !document.hidden) { this._last = performance.now(); this._raf = requestAnimationFrame(this._frame); } }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _frame(now) {
      this._raf = 0; this._ran = true; const dt = (now - this._last) / 1000; this._last = now;
      this.scene.update(dt); this.scene.paint();
      if (!this.scene.busy) return; // reduced motion: rest once the knob has settled
      this._raf = requestAnimationFrame(this._frame);
    }
  }
  EclipseSwitchElement.Scene = Scene;
  root.EclipseSwitch = EclipseSwitchElement;
  if (!customElements.get('eclipse-switch')) customElements.define('eclipse-switch', EclipseSwitchElement);
})(typeof window !== 'undefined' ? window : globalThis);
