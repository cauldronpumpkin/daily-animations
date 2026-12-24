// Renders a scripted demo of <snow-globe> (same scene engine, same canvas drawing) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./snow-globe.js');

const W = 720, H = 720, DUR = 20;
const ease = x => { x = Math.min(1, Math.max(0, x)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const lerp = (a, b, t) => a + (b - a) * t;
function cursor(ctx, x, y, down) {
  ctx.save(); ctx.translate(x, y); ctx.scale(down ? 1.25 : 1.45, down ? 1.25 : 1.45);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2B2440'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
// pointer path: [time, x, y, button down]
function pointer(keys, t) { for (let i = 1; i < keys.length; i++) if (t >= keys[i - 1][0] && t < keys[i][0]) { const a = keys[i - 1], b = keys[i]; if (a[1] == null || b[1] == null) return null; const u = ease((t - a[0]) / (b[0] - a[0])); return { x: lerp(a[1], b[1], u), y: lerp(a[2], b[2], u), down: !!a[3] }; } return null; }

const KEYS = [[4.6, 640, 640], [5.6, 380, 260, 1], [5.9, 520, 230, 1], [6.15, 250, 270, 1], [6.4, 520, 230, 1], [6.65, 260, 250, 1], [7.0, 400, 250, 0], [8.2, 660, 560, 0], [10.4, 660, 560, 0], [11.4, 300, 396, 1], [11.5, 300, 396, 0], [12.6, 296, 400, 1], [12.7, 296, 400, 0], [13.8, 690, 690, 0], [13.9, null]];
function* frames(fps) {
  const s = new Scene({ tag: 'Winter' }), canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), layer = createCanvas(W, H), k = W / 264; let was = false, at = null, drag = false, did = {}; s.shake(0.75);
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps, p = pointer(KEYS, t); if (p && p.down && !was) { at = p; if (t < 8) { drag = true; s.grab(); } else s.setLights(!s.lightT); } else if (p && p.down && drag) s.pull((p.x - at.x) / k, (p.y - at.y) / k); else if (was && drag) { drag = false; s.release(); } was = !!(p && p.down);
    if (!did.day && t > 14) { did.day = 1; s.setTime('day'); } if (!did.sh && t > 15.4) { did.sh = 1; s.shake(); } s.update(1 / fps);
    const d = s.day, mixc = (a, b) => a.map((v, i) => Math.round(lerp(v, b[i], d))), g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, `rgb(${mixc([58, 48, 92], [250, 236, 218])})`); g.addColorStop(0.86, `rgb(${mixc([92, 72, 118], [246, 222, 198])})`); g.addColorStop(0.861, `rgb(${mixc([74, 54, 92], [226, 194, 166])})`); g.addColorStop(1, `rgb(${mixc([60, 42, 78], [214, 180, 152])})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); s.draw(layer.getContext('2d'), W, H); ctx.drawImage(layer, 0, 0); if (p) cursor(ctx, p.x, p.y, p.down); yield { t, canvas };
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
