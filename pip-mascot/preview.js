// Renders a scripted demo of <pip-mascot> (same engine) to MP4 or stills.
// node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Sim } = require('./pip-mascot.js');
const W = 1080, H = 1080, S = 760, OX = (W - S) / 2, OY = 150, DUR = 18;
const toScreen = (x, y) => [OX + (x * S) / 512, OY + (y * S) / 512];
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
// pointer script, design-space coordinates
function pointerAt(t) {
  if (t < 2.6) return null;
  if (t < 5.6) { const u = (t - 2.6) / 3; const a = -0.5 + u * Math.PI * 1.6; return [256 + Math.cos(a) * 250, 290 + Math.sin(a) * 175]; }
  const seg = (t0, t1, a, b) => { const u = ease(Math.min(1, Math.max(0, (t - t0) / (t1 - t0)))); return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; };
  const endLoop = [256 + Math.cos(-0.5 + Math.PI * 1.6) * 250, 290 + Math.sin(-0.5 + Math.PI * 1.6) * 175];
  if (t < 6.4) return seg(5.6, 6.4, endLoop, [300, 330]);
  if (t < 8.7) return [300 + Math.sin((t - 6.4) * 2) * 6, 330 + Math.cos((t - 6.4) * 2) * 4];
  if (t < 9.4) return seg(8.7, 9.4, [300, 330], [600, 600]);
  if (t < 14.6) return null;
  if (t < 15.4) return seg(14.6, 15.4, [620, 80], [330, 240]);
  if (t < 16.0) return [330, 240];
  if (t < 16.5) return seg(16.0, 16.5, [330, 240], [270, 330]);
  return [270 + Math.sin(t * 2) * 5, 330];
}
const PRESSES = [7.2, 8.15, 16.9];

function background(ctx, t) {
  const g = ctx.createRadialGradient(W / 2, H * 0.42, 40, W / 2, H / 2, 820);
  g.addColorStop(0, '#FFF6EC'); g.addColorStop(1, '#FBD9C4');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const blobs = [[170, 210, 120, '#FFE3B8'], [900, 260, 90, '#FFD0C2'], [880, 880, 150, '#FFE0CC'], [150, 860, 110, '#FCE7D6']];
  blobs.forEach(([x, y, r, c], i) => { ctx.globalAlpha = 0.8; ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + Math.sin(t * 0.5 + i) * 14, y + Math.cos(t * 0.4 + i * 2) * 12, r, 0, Math.PI * 2); ctx.fill(); });
  ctx.globalAlpha = 1;
  // ground disc
  const gy = OY + (430 * S) / 512;
  const gg = ctx.createRadialGradient(W / 2, gy, 10, W / 2, gy, 380);
  gg.addColorStop(0, 'rgba(242,160,128,0.35)'); gg.addColorStop(1, 'rgba(242,160,128,0)');
  ctx.fillStyle = gg; ctx.beginPath(); ctx.ellipse(W / 2, gy, 380, 70, 0, 0, Math.PI * 2); ctx.fill();
}
function cursor(ctx, p, t) {
  if (!p) return;
  const [x, y] = toScreen(p[0], p[1]);
  for (const pt of PRESSES) { const k = (t - pt) / 0.5; if (k > 0 && k < 1) { ctx.strokeStyle = `rgba(43,27,61,${0.5 * (1 - k)})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, y, 10 + k * 50, 0, Math.PI * 2); ctx.stroke(); } }
  const down = PRESSES.some(pt => t >= pt && t < pt + 0.15);
  ctx.save(); ctx.translate(x, y); const s = down ? 1.35 : 1.6; ctx.scale(s, s);
  ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; ctx.strokeStyle = '#2B1B3D'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
}
function makeRunner(fps) {
  const sim = new Sim({ theme: 'peach', sleepAfter: 2.4, seed: 11 });
  let t = 0, pi = 0;
  return function step() {
    const p = pointerAt(t);
    if (p) sim.setPointer(p[0], p[1]); else sim.clearPointer();
    while (pi < PRESSES.length && t >= PRESSES[pi]) { const q = pointerAt(t); sim.press(q[0], q[1]); pi++; }
    sim.update(1 / fps);
    const out = { sim, t, p }; t += 1 / fps; return out;
  };
}
function paint(ctx, { sim, t, p }) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  background(ctx, t);
  ctx.save(); ctx.translate(OX, OY); sim.draw(ctx, S); ctx.restore();
  cursor(ctx, p, t);
  // gentle fade in/out for a clean loop
  const f = Math.max(0, 1 - t / 0.3, (t - (DUR - 0.4)) / 0.4);
  if (f > 0) { ctx.fillStyle = `rgba(251,217,196,${Math.min(1, f)})`; ctx.fillRect(0, 0, W, H); }
}
const args = process.argv.slice(2);
const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
if (args[0] === '--stills') {
  const dir = args[1], times = args.slice(2).map(Number); fs.mkdirSync(dir, { recursive: true });
  const fps = 60, run = makeRunner(fps); let f = 0;
  for (const tt of times) { let s; while (f / fps <= tt) { s = run(); f++; } paint(ctx, s); fs.writeFileSync(`${dir}/m${tt.toFixed(1)}.png`, canvas.toBuffer('image/png')); }
} else {
  const out = args[0], fps = Number(args[1] || 60), n = Math.round(DUR * fps), run = makeRunner(fps);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  (async () => { for (let i = 0; i < n; i++) { paint(ctx, run()); const b = Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer); if (!ff.stdin.write(b)) await new Promise(r => ff.stdin.once('drain', r)); } ff.stdin.end(); ff.on('close', c => console.log('done', n, 'frames, exit', c)); })();
}
