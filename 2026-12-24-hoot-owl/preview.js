// Renders a scripted demo of <hoot-owl> (same scene engine, same SVG) to MP4 or stills.
//   node preview.js out.mp4 [fps] [theme]   |    node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas, Image } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./hoot-owl.js');

const W = 720, H = 720, DUR = 18;
// [time, action]: pointer keys are [t, x, y] in look units (-1..1 around the face)
const KEYS = [[2.2, -1.3, -0.2], [3.4, 1.2, 0.4], [4.4, 0.9, -0.7], [5.2, 0.0, 0.1], [6.6, 0.1, 0.05], [7.6, -0.6, 0.9], [8.6, 0.0, 0.0]];
const ACTIONS = [[5.4, 'tap'], [8.0, 'tap'], [8.2, 'tap'], [9.4, 'leave'], [10.0, 'doze'], [12.6, 'near'], [15.4, 'tap']];
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a, b, t) => a + (b - a) * t;
function pointerAt(t) {
  if (t < KEYS[0][0] || t > 9.4) return null;
  for (let i = 1; i < KEYS.length; i++) if (t <= KEYS[i][0]) { const [t0, x0, y0] = KEYS[i - 1], [t1, x1, y1] = KEYS[i]; const u = ease((t - t0) / (t1 - t0)); return [lerp(x0, x1, u), lerp(y0, y1, u)]; }
  return KEYS[KEYS.length - 1].slice(1);
}
function bg(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1E2236'); g.addColorStop(1, '#2C2F4A');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const rg = ctx.createRadialGradient(W / 2, H * 0.42, 20, W / 2, H * 0.42, W * 0.5); rg.addColorStop(0, 'rgba(246,183,60,0.10)'); rg.addColorStop(1, 'rgba(246,183,60,0)');
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
}
function label(ctx, state) {
  ctx.font = '500 22px Inter, sans-serif'; ctx.textBaseline = 'middle';
  const w = ctx.measureText(state).width + 36, x = (W - w) / 2, y = H - 46;
  ctx.fillStyle = 'rgba(244,233,216,0.12)'; ctx.beginPath(); ctx.roundRect(x, y - 20, w, 40, 20); ctx.fill();
  ctx.fillStyle = 'rgba(244,233,216,0.85)'; ctx.fillText(state, x + 18, y + 1);
}
function cursor(ctx, p, t, taps) {
  if (!p) return;
  const x = W / 2 + p[0] * W * 0.3, y = H * 0.42 + p[1] * W * 0.3;
  for (const tt of taps) { const k = (t - tt) / 0.5; if (k > 0 && k < 1) { ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - k)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 8 + k * 40, 0, Math.PI * 2); ctx.stroke(); } }
  ctx.save(); ctx.translate(x, y); ctx.scale(1.4, 1.4);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#1E2236'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
function* frames(fps, theme) {
  const scene = new Scene({ theme, dozeAfter: 0 }); let ai = 0; let nearP = null;
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), taps = ACTIONS.filter(a => a[1] === 'tap').map(a => a[0]);
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps;
    while (ai < ACTIONS.length && t >= ACTIONS[ai][0]) {
      const a = ACTIONS[ai++][1];
      if (a === 'tap') scene.tap(); if (a === 'leave') scene.clearPointer(); if (a === 'doze') scene.doze();
      if (a === 'near') nearP = [12.6, 14.2];
      if (a === 'tap' && t > 15) nearP = null;
    }
    let p = pointerAt(t);
    if (nearP && t >= nearP[0] && t < nearP[1]) { const u = ease((t - nearP[0]) / (nearP[1] - nearP[0])); p = [lerp(1.6, 0.7, u), lerp(1.0, 0.2, u)]; }
    if (t >= 14.2 && t < 15.8) p = [lerp(0.7, 0.05, ease(Math.min(1, (t - 14.2) / 1.1))), lerp(0.2, 0.05, ease(Math.min(1, (t - 14.2) / 1.1)))];
    if (p) scene.setPointer(p[0], p[1]); else if (scene.ptr) scene.clearPointer();
    if (t > 15.9 && scene.ptr) scene.clearPointer();
    scene.update(1 / fps);
    bg(ctx);
    const img = new Image(); img.src = Buffer.from(scene.svg());
    ctx.drawImage(img, 60, 30, W - 120, W - 120);
    label(ctx, scene.state); cursor(ctx, t < 15.9 ? p : null, t, taps);
    yield { t, canvas };
  }
}
async function main() {
  const a = process.argv.slice(2);
  if (a[0] === '--stills') {
    const dir = a[1]; fs.mkdirSync(dir, { recursive: true }); const want = a.slice(2).map(Number), fps = 30;
    for (const { t, canvas } of frames(fps, process.env.THEME || 'slate')) { const hit = want.find(w => Math.abs(w - t) < 0.5 / fps); if (hit != null) fs.writeFileSync(`${dir}/t${hit}.png`, canvas.toBuffer('image/png')); if (t > Math.max(...want)) break; }
    return;
  }
  const out = a[0] || 'out.mp4', fps = +(a[1] || 30), theme = a[2] || 'slate';
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', out], { stdio: ['pipe', 'ignore', 'inherit'] });
  for (const { canvas } of frames(fps, theme)) {
    const buf = Buffer.from(canvas.getContext('2d').getImageData(0, 0, W, H).data.buffer);
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r));
}
main();
