// Renders a scripted demo of <lantern-lake> (same scene engine, same SVG) to MP4 or stills.
//   node preview.js out.mp4 [fps]    |    node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas, Image } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./lantern-lake.js');
const SW = 400, SH = 300; // the demo is 4:3, so scene units are 400 x 300

const W = 960, H = 720, K = W / SW, DUR = 16;
const TIMELINE = [[0, 'dusk'], [5.2, 'night'], [11.6, 'dawn']];
const TAPS = [[3.4, 300, 250], [8.6, 150, 55], [10.2, 262, 246], [14.2, 90, 262]];
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a, b, t) => a + (b - a) * t;
const KEYS = [[0.6, 60, 120], [2.6, 290, 236], [3.4, 300, 250], [5.0, 210, 180], [7.6, 120, 160], [8.6, 150, 55], [9.6, 230, 200], [10.2, 262, 246], [12.4, 330, 220], [14.2, 90, 262], [15.4, 40, 200]];
function pointerAt(t) {
  if (t < KEYS[0][0] || t > 15.6) return null;
  for (let i = 1; i < KEYS.length; i++) if (t <= KEYS[i][0]) { const [t0, x0, y0] = KEYS[i - 1], [t1, x1, y1] = KEYS[i]; const u = ease((t - t0) / (t1 - t0)); return [lerp(x0, x1, u), lerp(y0, y1, u)]; }
  return KEYS[KEYS.length - 1].slice(1);
}
function chips(ctx, state) {
  const names = ['dusk', 'night', 'dawn'];
  ctx.font = '500 22px Inter, sans-serif'; ctx.textBaseline = 'middle';
  const pad = 18, gap = 10, ws = names.map(n => ctx.measureText(n).width + pad * 2);
  let x = (W - ws.reduce((a, b) => a + b, 0) - gap * 2) / 2; const y = H - 44;
  names.forEach((n, i) => {
    const on = n === state; ctx.fillStyle = on ? 'rgba(255,240,210,0.85)' : 'rgba(10,10,25,0.35)';
    ctx.beginPath(); ctx.roundRect(x, y - 20, ws[i], 40, 20); ctx.fill();
    ctx.fillStyle = on ? '#2A1B3D' : 'rgba(255,255,255,0.75)'; ctx.fillText(n, x + pad, y + 1); x += ws[i] + gap;
  });
}
function cursor(ctx, p, t) {
  if (!p) return;
  const x = p[0] * K, y = p[1] * K;
  for (const [tt] of TAPS) { const k = (t - tt) / 0.5; if (k > 0 && k < 1) { ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - k)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 8 + k * 40, 0, Math.PI * 2); ctx.stroke(); } }
  const down = TAPS.some(([tt]) => t >= tt && t < tt + 0.15);
  ctx.save(); ctx.translate(x, y); const s = down ? 1.25 : 1.45; ctx.scale(s, s);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2A1B3D'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
function* frames(fps) {
  const scene = new Scene({ time: 'dusk', aspect: W / H }); let si = 0, ti = 0;
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps;
    while (si < TIMELINE.length && t >= TIMELINE[si][0]) scene.setTime(TIMELINE[si++][1]);
    const p = pointerAt(t); if (p) scene.setPointer(p[0] / SW, p[1] / SH); else scene.clearPointer();
    while (ti < TAPS.length && t >= TAPS[ti][0]) { scene.tap(TAPS[ti][1], TAPS[ti][2]); ti++; }
    scene.update(1 / fps);
    const img = new Image(); img.src = Buffer.from(scene.svg());
    ctx.drawImage(img, 0, 0, W, H);
    chips(ctx, scene.time); cursor(ctx, p, t);
    yield { t, canvas };
  }
}
async function main() {
  const a = process.argv.slice(2);
  if (a[0] === '--stills') {
    const dir = a[1]; fs.mkdirSync(dir, { recursive: true }); const want = a.slice(2).map(Number), fps = 30;
    for (const { t, canvas } of frames(fps)) { const hit = want.find(w => Math.abs(w - t) < 0.5 / fps); if (hit != null) fs.writeFileSync(`${dir}/t${hit}.png`, canvas.toBuffer('image/png')); if (t > Math.max(...want)) break; }
    return;
  }
  const out = a[0] || 'out.mp4', fps = +(a[1] || 30);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', out], { stdio: ['pipe', 'ignore', 'inherit'] });
  for (const { canvas } of frames(fps)) {
    const buf = Buffer.from(canvas.getContext('2d').getImageData(0, 0, W, H).data.buffer);
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r));
}
main();
