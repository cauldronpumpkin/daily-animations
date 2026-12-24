// Renders a scripted demo of <kaleido-glass> (same scene engine, same canvas drawing) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./kaleido-glass.js');

const W = 720, H = 720, DUR = 18;
const ease = x => { x = Math.min(1, Math.max(0, x)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const lerp = (a, b, t) => a + (b - a) * t;
function cursor(ctx, x, y, down) {
  ctx.save(); ctx.translate(x, y); ctx.scale(down ? 1.25 : 1.45, down ? 1.25 : 1.45);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2B2440'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
// pointer path: [time, x, y, button down]
function pointer(keys, t) { for (let i = 1; i < keys.length; i++) if (t >= keys[i - 1][0] && t < keys[i][0]) { const a = keys[i - 1], b = keys[i]; if (a[1] == null || b[1] == null) return null; const u = ease((t - a[0]) / (b[0] - a[0])); return { x: lerp(a[1], b[1], u), y: lerp(a[2], b[2], u), down: !!a[3] }; } return null; }

const R0 = 190, arc = a => [W / 2 + Math.cos(a) * R0, H / 2 - 10 + Math.sin(a) * R0];
const TAP = 9.4;
function hand(t) { // along a circle, to turn it; then a tap
  if (t > 3.2 && t < 4) { const u = ease((t - 3.2) / 0.8), q = arc(-0.4); return { x: lerp(660, q[0], u), y: lerp(660, q[1], u) }; } if (t >= 4 && t < 6.2) { const q = arc(-0.4 + 2.3 * ease((t - 4) / 2.2) - (t > 5.4 ? 0 : 0)); return { x: q[0], y: q[1], down: true }; } if (t >= 6.2 && t < 7.2) { const q = arc(1.9); return { x: q[0], y: q[1] }; }
  if (t >= 7.2 && t < TAP) { const q = arc(1.9), u = ease((t - 7.2) / 1.6); return { x: lerp(q[0], 400, u), y: lerp(q[1], 330, u) }; } if (t >= TAP && t < TAP + 0.14) return { x: 400, y: 330, down: true, tap: true }; if (t < 11 && t > TAP) { const u = ease((t - TAP - 0.3) / 1.2); return { x: lerp(400, 690, u), y: lerp(330, 700, u) }; } return null;
}
function* frames(fps) {
  const s = new Scene(), canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), layer = createCanvas(W, H), buf = createCanvas(4, 4), make = (w, h) => { if (buf.width !== w || buf.height !== h) { buf.width = w; buf.height = h; } return buf; }; let was = null, did = {};
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps, p = hand(t); if (p && p.down && !p.tap) { const a = Math.atan2(p.y - H / 2, p.x - W / 2); if (was == null) s.grab(); else s.drag(a - was, 1 / fps); was = a; } else if (was != null) { was = null; s.release(); } if (!did.k && t >= TAP) { did.k = 1; s.knock(); }
    if (!did.a && t > 11.6) { did.a = 1; s.setPalette('sea'); } if (!did.b && t > 14.8) { did.b = 1; s.setPalette('citrus'); } s.update(1 / fps);
    ctx.fillStyle = '#1C1630'; ctx.fillRect(0, 0, W, H); s.draw(layer.getContext('2d'), W, H, make); ctx.drawImage(layer, 0, 0); if (p) cursor(ctx, p.x, p.y, p.down); yield { t, canvas };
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
