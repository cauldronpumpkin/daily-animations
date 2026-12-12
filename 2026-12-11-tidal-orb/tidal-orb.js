/*!
 * <tidal-orb> — a liquid, shader-driven orb for voice, AI and status moments. No dependencies, one file.
 *
 *   <script src="tidal-orb.js"></script>
 *   <tidal-orb state="idle" palette="lagoon" style="width:220px;height:220px"></tidal-orb>
 *
 * States (blend smoothly into each other, like a Rive state machine):
 *   idle    slow swirl, breathing
 *   listen  surface ripples and glow follow `level` (0..1, e.g. microphone volume); gentle auto level if unset
 *   think   faster inward swirl with travelling bands, orb tightens
 *   speak   rhythmic swells and edge wobble that follow `level`, or a built-in speech rhythm if unset
 * Tap / click: a ripple from the touch point and a short bloom (also el.bloom()).
 * Pointer: the orb leans and its highlight follows the pointer.
 *
 * Attributes: state, palette="lagoon|ember|dusk|moss", colors="#deep,#mid,#light,#accent" (overrides palette),
 *             level="0..1", interactive="false" (no pointer or tap reactions).
 * Properties: el.state, el.level (number, or null for automatic), el.palette, el.colors
 * Methods:    el.bloom(x?, y?)  (x, y from -1 to 1 inside the orb; default centre)
 * Events:     "statechange" (detail.state), "tap" (detail.x, detail.y)
 * Rendering:  WebGL fragment shader; falls back to canvas 2D gradients where WebGL is missing.
 * Accessibility: honours prefers-reduced-motion (very slow flow, no pulses). role="img" with aria-label.
 * The state engine (TidalOrb.Engine) also runs in Node, for video export.
 */
(function (root) {
  'use strict';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const approach = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

  const PALETTES = {
    lagoon: ['#0A3442', '#16A89C', '#B4F2DC', '#FF8A6B'],
    ember:  ['#33101C', '#E0533A', '#FFCB86', '#FFF1C9'],
    dusk:   ['#211638', '#C9578F', '#FFD3E4', '#78D5FF'],
    moss:   ['#122A18', '#5FAE4B', '#E6F6B4', '#FFC94D'],
  };
  const STATES = {
    idle:   { speed: 0.32, swirl: 0.55, energy: 0.20, scale: 1.00, wobble: 0.010, glow: 0.40, bands: 0.0, breath: 1.0 },
    listen: { speed: 0.55, swirl: 0.80, energy: 0.50, scale: 1.04, wobble: 0.030, glow: 0.70, bands: 0.0, breath: 0.4 },
    think:  { speed: 1.45, swirl: 1.90, energy: 0.60, scale: 0.91, wobble: 0.012, glow: 0.55, bands: 1.0, breath: 0.2 },
    speak:  { speed: 0.85, swirl: 0.90, energy: 0.75, scale: 1.00, wobble: 0.028, glow: 0.80, bands: 0.0, breath: 0.0 },
  };
  const KEYS = Object.keys(STATES.idle);

  function hexToRgb(h) {
    const m = String(h).trim().replace('#', '');
    const s = m.length === 3 ? m.split('').map(c => c + c).join('') : m;
    const n = parseInt(s, 16);
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  // Built-in rhythms used when no level is given
  function speechLevel(t) {
    const syll = Math.abs(Math.sin(t * 7.3)) * (0.55 + 0.45 * Math.sin(t * 1.7));
    const phrase = 0.5 + 0.5 * Math.sin(t * 0.9 + 1.2);
    return clamp(syll * (0.35 + 0.65 * phrase) + 0.12 * Math.pow(Math.sin(t * 23.0), 2), 0, 1);
  }
  function listenLevel(t) { return clamp(0.32 + 0.22 * Math.sin(t * 3.1) * Math.sin(t * 1.3 + 0.7) + 0.08 * Math.sin(t * 11.0), 0, 1); }

  // Pure state engine: no DOM. update(dt) then uniforms().
  class Engine {
    constructor(opts = {}) {
      this.state = STATES[opts.state] ? opts.state : 'idle';
      this.cur = Object.assign({}, STATES[this.state]);
      this.phase = 0; this.time = 0;
      this.level = 0; this.levelInput = null;
      this.ptr = [0, 0]; this.ptrTarget = [0, 0];
      this.bloomAmt = 0; this.rip = [0, 0, 2];
      this.reduced = !!opts.reduced;
    }
    setState(s) { if (STATES[s]) this.state = s; }
    setPointer(x, y) { this.ptrTarget = [clamp(x, -1, 1), clamp(y, -1, 1)]; }
    clearPointer() { this.ptrTarget = [0, 0]; }
    bloom(x = 0, y = 0) {
      const l = Math.hypot(x, y), k = l > 0.8 ? 0.8 / l : 1;
      this.rip = [x * k, y * k, 0]; this.bloomAmt = 1;
    }
    update(dt) {
      dt = clamp(dt, 0, 0.1);
      const target = STATES[this.state];
      for (const k of KEYS) this.cur[k] = approach(this.cur[k], target[k], 3.2, dt);
      const motion = this.reduced ? 0.12 : 1;
      this.phase += dt * this.cur.speed * motion;
      this.time += dt;
      let lt = 0;
      if (this.state === 'listen') lt = this.levelInput == null ? listenLevel(this.time) : this.levelInput;
      else if (this.state === 'speak') lt = this.levelInput == null ? speechLevel(this.time) : this.levelInput;
      if (this.reduced) lt *= 0.25;
      this.level = approach(this.level, clamp(lt, 0, 1), lt > this.level ? 22 : 9, dt);
      this.bloomAmt = Math.max(0, this.bloomAmt - dt * 1.15);
      if (this.rip[2] < 2) this.rip[2] += dt * (this.reduced ? 0.6 : 0.95);
      this.ptr[0] = approach(this.ptr[0], this.ptrTarget[0], 6, dt);
      this.ptr[1] = approach(this.ptr[1], this.ptrTarget[1], 6, dt);
    }
    uniforms() {
      const c = this.cur, L = this.level, B = this.reduced ? this.bloomAmt * 0.3 : this.bloomAmt;
      const breath = this.reduced ? 0 : c.breath * 0.018 * Math.sin(this.time * 1.4);
      return {
        phase: this.phase, time: this.time,
        scale: c.scale * (1 + breath) + L * 0.055 + B * 0.07,
        swirl: c.swirl, energy: c.energy + L * 0.4 + B * 0.6,
        wobble: c.wobble + L * 0.045, glow: c.glow + L * 0.35 + B * 0.7,
        bands: c.bands, ptr: this.ptr.slice(), rip: this.rip.slice(),
      };
    }
  }

  const VERT = 'attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
  const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes; uniform float uPhase, uScale, uSwirl, uEnergy, uWobble, uGlow, uBands;
uniform vec2 uPtr; uniform vec3 uRip; uniform vec3 uDeep, uMid, uLight, uAcc;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = vec2(1.6 * p.x - 1.2 * p.y, 1.2 * p.x + 1.6 * p.y); a *= 0.5; } return v; }
void main(){
  float S = min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / S;
  vec2 p = uv - uPtr * 0.035;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float R = 0.30 * uScale;
  float w = uWobble * (0.6 * sin(ang * 3.0 + uPhase * 2.1) + 0.4 * sin(ang * 5.0 - uPhase * 3.3) + 1.2 * (noise(vec2(ang * 1.5 + 9.0, uPhase)) - 0.5));
  float edge = R * (1.0 + w);
  float d = r / edge;
  float aa = 1.5 / (S * edge);
  float inside = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);
  float z = sqrt(max(0.0, 1.0 - d * d));
  vec2 q = p / edge;
  float rot = uSwirl * (1.0 - d) * 1.4 + uPhase * 0.3;
  float cs = cos(rot), sn = sin(rot);
  vec2 s = vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y) / (0.55 + 0.45 * z);
  vec2 k = s * 1.6 + vec2(3.1, 1.7);
  vec2 warp = vec2(fbm(k + vec2(0.0, uPhase * 0.9)), fbm(k + vec2(5.2 - uPhase * 0.7, 1.3)));
  float n = fbm(k + 2.2 * warp + vec2(uPhase * 0.25, -uPhase * 0.2));
  n += uBands * 0.16 * sin(length(s) * 9.0 - uPhase * 4.0 + n * 4.0);
  vec3 col = mix(uDeep, uMid, smoothstep(0.25, 0.68, n));
  col = mix(col, uLight, smoothstep(0.58, 0.95, n + 0.25 * uEnergy * warp.x));
  float vein = (1.0 - smoothstep(0.0, 0.035, abs(n - 0.52 - 0.04 * sin(uPhase)))) * (0.35 + 0.65 * min(uEnergy, 1.2));
  col = mix(col, uAcc, vein * 0.6);
  vec3 N = vec3(q, z);
  vec3 L = normalize(vec3(uPtr.x * 0.6 - 0.35, uPtr.y * 0.6 + 0.45, 0.8));
  col *= 0.55 + 0.45 * max(dot(N, L), 0.0);
  col += uLight * pow(1.0 - z, 2.5) * (0.35 + 0.4 * uGlow);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  col += vec3(pow(max(dot(N, H), 0.0), 60.0) * 0.55);
  float ra = uRip.z;
  float ring = exp(-pow((length(q - uRip.xy) - ra * 0.95) * 7.0, 2.0)) * max(0.0, 1.0 - ra);
  col += uLight * ring * 0.9;
  col = min(col, vec3(1.0));
  float halo = exp(-max(r - edge, 0.0) / (0.035 + 0.035 * uGlow)) * (1.0 - inside) * (1.0 - smoothstep(0.36, 0.5, r));
  float ha = halo * (0.22 + 0.4 * min(uGlow, 1.4));
  vec3 hc = mix(uMid, uLight, 0.4);
  gl_FragColor = vec4(col * inside + hc * ha, inside + ha * (1.0 - inside));
}`;

  if (typeof module !== 'undefined' && module.exports) module.exports = { Engine, PALETTES, STATES, FRAG, hexToRgb, speechLevel, listenLevel };
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;

  const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  class TidalOrbElement extends HTMLElement {
    static get observedAttributes() { return ['state', 'palette', 'colors', 'level', 'interactive']; }
    constructor() {
      super();
      const sh = this.attachShadow({ mode: 'open' });
      sh.innerHTML = '<style>:host{display:inline-block;width:200px;height:200px;position:relative;touch-action:manipulation;-webkit-tap-highlight-color:transparent}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas></canvas>';
      this.canvas = sh.querySelector('canvas');
      this.engine = new Engine({ reduced: reducedQuery ? reducedQuery.matches : false });
      this._colors = PALETTES.lagoon.map(hexToRgb);
      this._raf = 0; this._last = 0; this._visible = true; this._connected = false;
      this._onFrame = this._onFrame.bind(this);
      this._onMove = e => { if (!this._interactive()) return; const p = this._local(e); this.engine.setPointer(p[0] * 0.8, p[1] * 0.8); this._wake(); };
      this._onLeave = () => { this.engine.clearPointer(); this._wake(); };
      this._onDown = e => {
        if (!this._interactive()) return;
        const p = this._local(e), u = this.engine.uniforms(), R = 0.30 * u.scale;
        const m = Math.min(this.clientWidth, this.clientHeight) || 1;
        const k = Math.max(this.clientWidth, 1) / m, j = Math.max(this.clientHeight, 1) / m;
        this.bloom(p[0] * 0.5 * k / R, p[1] * 0.5 * j / R);
        this.dispatchEvent(new CustomEvent('tap', { detail: { x: p[0], y: p[1] }, bubbles: true }));
      };
      this._onReduce = () => { this.engine.reduced = reducedQuery.matches; this._wake(); };
      this._onVis = () => { if (document.hidden) this._stop(); else this._wake(); };
    }
    connectedCallback() {
      this._connected = true;
      if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
      this._label();
      this._applyColors();
      this.addEventListener('pointermove', this._onMove);
      this.addEventListener('pointerleave', this._onLeave);
      this.addEventListener('pointerdown', this._onDown);
      if (reducedQuery && reducedQuery.addEventListener) reducedQuery.addEventListener('change', this._onReduce);
      document.addEventListener('visibilitychange', this._onVis);
      this._ro = new ResizeObserver(() => { this._resize(); this._wake(); });
      this._ro.observe(this);
      if ('IntersectionObserver' in window) {
        this._io = new IntersectionObserver(es => { this._visible = es[es.length - 1].isIntersecting; if (this._visible) this._wake(); else this._stop(); });
        this._io.observe(this);
      }
      this._initGL();
      this._resize();
      this._wake();
    }
    disconnectedCallback() {
      this._connected = false;
      this._stop();
      this.removeEventListener('pointermove', this._onMove);
      this.removeEventListener('pointerleave', this._onLeave);
      this.removeEventListener('pointerdown', this._onDown);
      if (reducedQuery && reducedQuery.removeEventListener) reducedQuery.removeEventListener('change', this._onReduce);
      document.removeEventListener('visibilitychange', this._onVis);
      if (this._ro) this._ro.disconnect();
      if (this._io) this._io.disconnect();
    }
    attributeChangedCallback(name, _old, val) {
      if (name === 'state') this.state = val || 'idle';
      else if (name === 'palette' || name === 'colors') this._applyColors();
      else if (name === 'level') this.engine.levelInput = val == null || val === '' ? null : clamp(parseFloat(val) || 0, 0, 1);
      this._wake();
    }
    get state() { return this.engine.state; }
    set state(s) {
      if (!STATES[s] || s === this.engine.state) return;
      this.engine.setState(s);
      if (this.getAttribute('state') !== s) this.setAttribute('state', s);
      this._label();
      this.dispatchEvent(new CustomEvent('statechange', { detail: { state: s }, bubbles: true }));
      this._wake();
    }
    get level() { return this.engine.levelInput; }
    set level(v) { this.engine.levelInput = v == null ? null : clamp(Number(v) || 0, 0, 1); this._wake(); }
    get palette() { return this.getAttribute('palette') || 'lagoon'; }
    set palette(v) { this.setAttribute('palette', v); }
    get colors() { return this.getAttribute('colors'); }
    set colors(v) { if (v == null) this.removeAttribute('colors'); else this.setAttribute('colors', Array.isArray(v) ? v.join(',') : v); }
    bloom(x = 0, y = 0) { this.engine.bloom(x, y); this._wake(); }

    _interactive() { return this.getAttribute('interactive') !== 'false'; }
    _label() { if (!this.hasAttribute('aria-label') || this._autoLabel) { this._autoLabel = true; this.setAttribute('aria-label', 'Animated orb, ' + this.engine.state); } }
    _applyColors() {
      const custom = (this.getAttribute('colors') || '').split(',').map(hexToRgb).filter(Boolean);
      this._colors = custom.length === 4 ? custom : (PALETTES[this.getAttribute('palette')] || PALETTES.lagoon).map(hexToRgb);
      this._wake();
    }
    _local(e) {
      const r = this.getBoundingClientRect();
      return [((e.clientX - r.left) / Math.max(r.width, 1)) * 2 - 1, -(((e.clientY - r.top) / Math.max(r.height, 1)) * 2 - 1)];
    }
    _resize() {
      const w = this.clientWidth, h = this.clientHeight;
      let dpr = Math.min(window.devicePixelRatio || 1, 2);
      const maxPx = 1.6e6; if (w * h * dpr * dpr > maxPx) dpr = Math.sqrt(maxPx / Math.max(w * h, 1));
      const cw = Math.max(1, Math.round(w * dpr)), ch = Math.max(1, Math.round(h * dpr));
      if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    }
    _initGL() {
      if (this._gl || this._ctx2d) return;
      const c = this.canvas;
      c.addEventListener('webglcontextlost', e => { e.preventDefault(); this._gl = null; this._stop(); });
      c.addEventListener('webglcontextrestored', () => { this._initGL(); this._wake(); });
      const gl = c.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false }) || c.getContext('experimental-webgl');
      if (!gl) { this._ctx2d = c.getContext('2d'); return; }
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      try {
        const prog = gl.createProgram();
        gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
        gl.useProgram(prog);
        const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        this._u = {};
        for (const n of ['uRes', 'uPhase', 'uScale', 'uSwirl', 'uEnergy', 'uWobble', 'uGlow', 'uBands', 'uPtr', 'uRip', 'uDeep', 'uMid', 'uLight', 'uAcc']) this._u[n] = gl.getUniformLocation(prog, n);
        gl.clearColor(0, 0, 0, 0);
        this._gl = gl;
      } catch (err) {
        console.warn('<tidal-orb> WebGL failed, using canvas 2D:', err);
        this._gl = null;
        const fresh = document.createElement('canvas'); c.replaceWith(fresh); this.canvas = fresh; this._ctx2d = fresh.getContext('2d'); this._resize();
      }
    }
    _wake() {
      if (!this._connected || !this._visible || this._raf || (typeof document !== 'undefined' && document.hidden)) return;
      this._last = performance.now();
      this._raf = requestAnimationFrame(this._onFrame);
    }
    _stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; }
    _onFrame(now) {
      this._raf = 0;
      const dt = (now - this._last) / 1000; this._last = now;
      this.engine.update(dt);
      this._draw();
      // Reduced motion: keep drawing only while things are still settling, then rest.
      if (this.engine.reduced && this._settled()) return;
      this._raf = requestAnimationFrame(this._onFrame);
    }
    _settled() {
      const e = this.engine, t = STATES[e.state];
      return KEYS.every(k => Math.abs(e.cur[k] - t[k]) < 0.002) && e.bloomAmt === 0 && e.rip[2] >= 2 && Math.abs(e.ptr[0] - e.ptrTarget[0]) < 0.002 && Math.abs(e.ptr[1] - e.ptrTarget[1]) < 0.002 && e.level < 0.01;
    }
    _draw() {
      const u = this.engine.uniforms(), [deep, mid, light, acc] = this._colors, c = this.canvas;
      if (this._gl) {
        const gl = this._gl, U = this._u;
        gl.viewport(0, 0, c.width, c.height); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(U.uRes, c.width, c.height);
        gl.uniform1f(U.uPhase, u.phase % 1000); gl.uniform1f(U.uScale, u.scale); gl.uniform1f(U.uSwirl, u.swirl);
        gl.uniform1f(U.uEnergy, u.energy); gl.uniform1f(U.uWobble, u.wobble); gl.uniform1f(U.uGlow, u.glow); gl.uniform1f(U.uBands, u.bands);
        gl.uniform2f(U.uPtr, u.ptr[0], u.ptr[1]); gl.uniform3f(U.uRip, u.rip[0], u.rip[1], u.rip[2]);
        gl.uniform3fv(U.uDeep, deep); gl.uniform3fv(U.uMid, mid); gl.uniform3fv(U.uLight, light); gl.uniform3fv(U.uAcc, acc);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else if (this._ctx2d) {
        draw2D(this._ctx2d, c.width, c.height, u, this._colors);
      }
    }
  }

  // Canvas 2D fallback: layered gradients that follow the same uniforms.
  function draw2D(ctx, W, H, u, cols) {
    const css = (c, a) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;
    const S = Math.min(W, H), R = 0.30 * u.scale * S * (1 + u.wobble * Math.sin(u.phase * 2.1));
    const cx = W / 2 + u.ptr[0] * 0.035 * S, cy = H / 2 - u.ptr[1] * 0.035 * S;
    ctx.clearRect(0, 0, W, H);
    const halo = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * (1.35 + 0.2 * u.glow));
    halo.addColorStop(0, css(cols[1], 0.25 + 0.3 * Math.min(u.glow, 1.4))); halo.addColorStop(1, css(cols[1], 0));
    ctx.fillStyle = halo; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    const base = ctx.createRadialGradient(cx, cy, 0, cx, cy, R); base.addColorStop(0, css(cols[1], 1)); base.addColorStop(1, css(cols[0], 1));
    ctx.fillStyle = base; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    for (let i = 0; i < 3; i++) {
      const a = u.phase * (0.8 + i * 0.35) * (1 + u.swirl * 0.3) + i * 2.1, bx = cx + Math.cos(a) * R * 0.42, by = cy + Math.sin(a * 1.3) * R * 0.42;
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, R * 0.7); g.addColorStop(0, css(i === 2 ? cols[3] : cols[2], 0.55)); g.addColorStop(1, css(cols[2], 0));
      ctx.fillStyle = g; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    }
    const hx = cx + (u.ptr[0] * 0.6 - 0.35) * R * 0.6, hy = cy - (u.ptr[1] * 0.6 + 0.45) * R * 0.6;
    const hl = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 0.35); hl.addColorStop(0, 'rgba(255,255,255,0.55)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hl; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    if (u.rip[2] < 1) { ctx.strokeStyle = css(cols[2], 0.6 * (1 - u.rip[2])); ctx.lineWidth = R * 0.05; ctx.beginPath(); ctx.arc(cx + u.rip[0] * R, cy - u.rip[1] * R, u.rip[2] * 0.95 * R, 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore();
  }

  TidalOrbElement.Engine = Engine; TidalOrbElement.PALETTES = PALETTES;
  root.TidalOrb = TidalOrbElement;
  if (!customElements.get('tidal-orb')) customElements.define('tidal-orb', TidalOrbElement);
})(typeof window !== 'undefined' ? window : globalThis);
