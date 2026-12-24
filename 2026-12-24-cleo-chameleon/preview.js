// Renders a scripted demo of <cleo-chameleon> (same scene engine, same canvas drawing) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./cleo-chameleon.js');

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

const KEYS = [[0.4, 640, 640], [1.6, 560, 210, 1], [1.7, 560, 210, 0], [4.2, 600, 420, 0], [5.0, 470, 150, 1], [5.1, 470, 150, 0], [8.2, 330, 130, 0], [9.0, 610, 330, 1], [9.1, 610, 330, 0], [9.5, 560, 170, 1], [9.6, 560, 170, 0], [10.4, 660, 600, 0], [11.4, 690, 690, 0], [11.5, null]];
function* frames(fps) {
  const s = new Scene({ bugs: 'auto' }), canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), layer = createCanvas(W, H), k = W / 260; s.visit = 12.6; let was = false; const bg = [250, 240, 222];
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps, p = pointer(KEYS, t); if (p) { s.setPointer((p.x - W / 2) / k, (p.y - H / 2) / k); if (p.down && !was) s.feed(null, (p.x - W / 2) / k, (p.y - H / 2) / k); was = p.down; } else s.clearPointer(); s.update(1 / fps);
    ctx.fillStyle = `rgb(${bg})`; ctx.fillRect(0, 0, W, H); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.arc(W / 2, H / 2 - 14, 292, 0, 7); ctx.fill(); s.draw(layer.getContext('2d'), W, H); ctx.drawImage(layer, 0, 0);
    ctx.font = '500 22px Inter, sans-serif'; const w = ctx.measureText(s.mood).width + 36; ctx.fillStyle = 'rgba(70,50,30,0.08)'; ctx.beginPath(); ctx.roundRect((W - w) / 2, H - 62, w, 40, 20); ctx.fill(); ctx.fillStyle = 'rgba(70,50,30,0.75)'; ctx.fillText(s.mood, (W - w) / 2 + 18, H - 34); if (p) cursor(ctx, p.x, p.y, p.down); yield { t, canvas };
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
