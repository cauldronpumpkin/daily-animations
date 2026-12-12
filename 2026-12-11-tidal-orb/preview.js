// Renders a scripted demo of <tidal-orb> to MP4 or stills, on the CPU.
// The shader in tidal-orb.js is ported line for line below (shade()); the state engine is the real one.
//   node preview.js out.mp4 [fps]    |    node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas, ImageData } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Engine, PALETTES, hexToRgb } = require('./tidal-orb.js');

const W = 720, H = 720, DUR = 14;
const fract = x => x - Math.floor(x);
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash(x, y) { x = fract(x * 123.34); y = fract(y * 456.21); const d = x * (x + 45.32) + y * (y + 45.32); x += d; y += d; return fract(x * y); }
function noise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return mix(mix(hash(ix, iy), hash(ix + 1, iy), ux), mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), ux), uy);
}
function fbm(x, y) { let v = 0, a = 0.5; for (let i = 0; i < 4; i++) { v += a * noise(x, y); const nx = 1.6 * x - 1.2 * y, ny = 1.2 * x + 1.6 * y; x = nx; y = ny; a *= 0.5; } return v; }
function norm3(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }

// returns premultiplied [r,g,b,a] in 0..1 for pixel centre (fx, fy) in GL coordinates (y up)
function shade(fx, fy, u, C, out) {
  const S = Math.min(W, H);
  const uvx = (fx - 0.5 * W) / S, uvy = (fy - 0.5 * H) / S;
  const px = uvx - u.ptr[0] * 0.035, py = uvy - u.ptr[1] * 0.035;
  const r = Math.hypot(px, py);
  if (r > 0.5) { out[0] = out[1] = out[2] = out[3] = 0; return; }
  const ang = Math.atan2(py, px), R = 0.30 * u.scale;
  const w = u.wobble * (0.6 * Math.sin(ang * 3 + u.phase * 2.1) + 0.4 * Math.sin(ang * 5 - u.phase * 3.3) + 1.2 * (noise(ang * 1.5 + 9, u.phase) - 0.5));
  const edge = R * (1 + w), d = r / edge, aa = 1.5 / (S * edge);
  const inside = 1 - smoothstep(1 - aa, 1 + aa, d);
  const glow = u.glow;
  const halo = Math.exp(-Math.max(r - edge, 0) / (0.035 + 0.035 * glow)) * (1 - inside) * smoothstep(0.5, 0.36, r);
  const ha = halo * (0.22 + 0.4 * Math.min(glow, 1.4));
  const hc = [mix(C.mid[0], C.light[0], 0.4), mix(C.mid[1], C.light[1], 0.4), mix(C.mid[2], C.light[2], 0.4)];
  let col = [0, 0, 0];
  if (inside > 0) {
    const z = Math.sqrt(Math.max(0, 1 - d * d));
    const qx = px / edge, qy = py / edge;
    const rot = u.swirl * (1 - d) * 1.4 + u.phase * 0.3, cs = Math.cos(rot), sn = Math.sin(rot);
    const bul = 0.55 + 0.45 * z;
    const sx = (cs * qx - sn * qy) / bul, sy = (sn * qx + cs * qy) / bul;
    const kx = sx * 1.6 + 3.1, ky = sy * 1.6 + 1.7;
    const wx = fbm(kx, ky + u.phase * 0.9), wy = fbm(kx + 5.2 - u.phase * 0.7, ky + 1.3);
    let n = fbm(kx + 2.2 * wx + u.phase * 0.25, ky + 2.2 * wy - u.phase * 0.2);
    n += u.bands * 0.16 * Math.sin(Math.hypot(sx, sy) * 9 - u.phase * 4 + n * 4);
    const t1 = smoothstep(0.25, 0.68, n), t2 = smoothstep(0.58, 0.95, n + 0.25 * u.energy * wx);
    const vein = smoothstep(0.035, 0, Math.abs(n - 0.52 - 0.04 * Math.sin(u.phase))) * (0.35 + 0.65 * Math.min(u.energy, 1.2));
    const L = norm3([u.ptr[0] * 0.6 - 0.35, u.ptr[1] * 0.6 + 0.45, 0.8]);
    const diff = 0.55 + 0.45 * Math.max(qx * L[0] + qy * L[1] + z * L[2], 0);
    const Hh = norm3([L[0], L[1], L[2] + 1]);
    const spec = Math.pow(Math.max(qx * Hh[0] + qy * Hh[1] + z * Hh[2], 0), 60) * 0.55;
    const fres = Math.pow(1 - z, 2.5) * (0.35 + 0.4 * glow);
    const ra = u.rip[2];
    const ring = Math.exp(-Math.pow((Math.hypot(qx - u.rip[0], qy - u.rip[1]) - ra * 0.95) * 7, 2)) * Math.max(0, 1 - ra);
    for (let i = 0; i < 3; i++) {
      let c = mix(C.deep[i], C.mid[i], t1);
      c = mix(c, C.light[i], t2);
      c = mix(c, C.acc[i], vein * 0.6);
      c *= diff;
      c += C.light[i] * fres + spec + C.light[i] * ring * 0.9;
      col[i] = Math.min(c, 1);
    }
  }
  for (let i = 0; i < 3; i++) out[i] = col[i] * inside + hc[i] * ha;
  out[3] = inside + ha * (1 - inside);
}

function renderOrb(u, C) {
  const data = new Uint8ClampedArray(W * H * 4), px = [0, 0, 0, 0];
  for (let y = 0; y < H; y++) {
    const fy = H - y - 0.5;
    for (let x = 0; x < W; x++) {
      shade(x + 0.5, fy, u, C, px);
      const a = px[3], o = (y * W + x) * 4;
      if (a <= 0.0005) continue;
      // un-premultiply for ImageData
      data[o] = (px[0] / a) * 255; data[o + 1] = (px[1] / a) * 255; data[o + 2] = (px[2] / a) * 255; data[o + 3] = a * 255;
    }
  }
  return new ImageData(data, W, H);
}

// ---- demo script ----
const STATES_AT = [[0, 'idle'], [4.2, 'listen'], [7.4, 'think'], [10.4, 'speak'], [12.9, 'idle']];
const TAP = { t: 12.6, x: 0.25, y: 0.2 };
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
function pointerAt(t) { // -1..1, y up; null = no pointer
  if (t < 1.6 || t > 13.4) return null;
  if (t < 4.0) { const a = (t - 1.6) * 2.2; return [0.55 * Math.cos(a), 0.45 * Math.sin(a * 1.3)]; }
  if (t < 12.0) return null;
  const k = ease(Math.min(1, (t - 12.0) / 0.55)); return [mix(0.9, 0.25, k), mix(-0.6, 0.2, k)];
}

const bg = (ctx, t) => {
  const g = ctx.createRadialGradient(W / 2, H * 0.45, 30, W / 2, H / 2, W * 0.75);
  g.addColorStop(0, '#13202A'); g.addColorStop(1, '#070C11'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
};
function chips(ctx, state) {
  const names = ['idle', 'listen', 'think', 'speak'];
  ctx.font = '500 20px Inter, sans-serif'; ctx.textBaseline = 'middle';
  const pad = 16, gap = 10, ws = names.map(n => ctx.measureText(n).width + pad * 2);
  let x = (W - ws.reduce((a, b) => a + b, 0) - gap * 3) / 2; const y = H - 56;
  names.forEach((n, i) => {
    const on = n === state; ctx.fillStyle = on ? 'rgba(180,242,220,0.16)' : 'rgba(255,255,255,0.04)';
    ctx.beginPath(); ctx.roundRect(x, y - 19, ws[i], 38, 19); ctx.fill();
    ctx.fillStyle = on ? '#B4F2DC' : 'rgba(255,255,255,0.38)'; ctx.fillText(n, x + pad, y + 1); x += ws[i] + gap;
  });
}
function cursor(ctx, p, t) {
  if (!p) return;
  const x = (p[0] * 0.5 + 0.5) * W, y = (0.5 - p[1] * 0.5) * H;
  const k = (t - TAP.t) / 0.5; if (k > 0 && k < 1) { ctx.strokeStyle = `rgba(255,255,255,${0.5 * (1 - k)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 8 + k * 40, 0, Math.PI * 2); ctx.stroke(); }
  ctx.save(); ctx.translate(x, y); const s = t >= TAP.t && t < TAP.t + 0.15 ? 1.2 : 1.4; ctx.scale(s, s);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#0A3442'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}

function* frames(fps, palette = 'lagoon') {
  const pal = PALETTES[palette].map(hexToRgb); const C = { deep: pal[0], mid: pal[1], light: pal[2], acc: pal[3] };
  const eng = new Engine(); let si = 0, tapped = false;
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  const orb = createCanvas(W, H), octx = orb.getContext('2d');
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps;
    while (si < STATES_AT.length && t >= STATES_AT[si][0]) eng.setState(STATES_AT[si++][1]);
    const p = pointerAt(t); if (p) eng.setPointer(p[0] * 0.8, p[1] * 0.8); else eng.clearPointer();
    if (!tapped && t >= TAP.t) { const R = 0.30 * eng.uniforms().scale; eng.bloom(TAP.x * 0.5 / R, TAP.y * 0.5 / R); tapped = true; }
    eng.update(1 / fps);
    bg(ctx, t); octx.clearRect(0, 0, W, H); octx.putImageData(renderOrb(eng.uniforms(), C), 0, 0); ctx.drawImage(orb, 0, 0);
    chips(ctx, eng.state); cursor(ctx, p, t);
    yield { t, canvas };
  }
}

async function main() {
  const a = process.argv.slice(2);
  if (a[0] === '--stills') {
    const dir = a[1]; fs.mkdirSync(dir, { recursive: true }); const want = a.slice(2).map(Number); const fps = 30;
    for (const { t, canvas } of frames(fps)) { const hit = want.find(w => Math.abs(w - t) < 0.5 / fps); if (hit != null) fs.writeFileSync(`${dir}/t${hit}.png`, canvas.toBuffer('image/png')); if (t > Math.max(...want)) break; }
    return;
  }
  const out = a[0] || 'out.mp4', fps = +(a[1] || 30);
  const ff = spawn('ffmpeg', ['-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', out], { stdio: ['pipe', 'ignore', 'inherit'] });
  for (const { canvas } of frames(fps)) {
    const buf = Buffer.from(canvas.getContext('2d').getImageData(0, 0, W, H).data.buffer);
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r));
}
main();
