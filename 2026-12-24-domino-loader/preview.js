// Renders a scripted demo of <domino-loader> (same scene engine, same canvas drawing) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./domino-loader.js');

const W = 960, H = 540, DUR = 16;
const ease = x => { x = Math.min(1, Math.max(0, x)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const lerp = (a, b, t) => a + (b - a) * t;
function cursor(ctx, x, y, down) {
  ctx.save(); ctx.translate(x, y); ctx.scale(down ? 1.25 : 1.45, down ? 1.25 : 1.45);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2B2440'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
// pointer path: [time, x, y, button down]
function pointer(keys, t) { for (let i = 1; i < keys.length; i++) if (t >= keys[i - 1][0] && t < keys[i][0]) { const a = keys[i - 1], b = keys[i]; if (a[1] == null || b[1] == null) return null; const u = ease((t - a[0]) / (b[0] - a[0])); return { x: lerp(a[1], b[1], u), y: lerp(a[2], b[2], u), down: !!a[3] }; } return null; }

const KEYS = [[4.0, 420, 480], [4.8, 330, 290, 1], [6.0, 130, 300, 0], [6.5, 130, 306, 0], [7.4, 190, 330, 1], [7.5, 190, 330, 0], [8.4, 60, 500, 0], [8.5, null]];
function* frames(fps) {
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), a = new Scene(), b = new Scene({ progress: 0, base: '#F3EEFF', colors: '#7C6BFF,#3FC7E8,#4BE0A8,#B18CFF' }), c = new Scene({ count: 12, colors: '#FF8A3D' }), la = createCanvas(470, 470), lb = createCanvas(340, 340), lc = createCanvas(56, 56); let was = false, last = null, done = false, again = false, hopped = false;
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps, p = pointer(KEYS, t); if (p && p.down && !was) { last = p; if (t < 7) a.grab(); else a.hop(a.nearest(p.x - 10, p.y - 35)); } else if (p && p.down && t < 7) { a.turn((p.x - last.x) * a.view / 470, 0, 1 / fps); last = p; } else if (was && !(p && p.down) && t < 7.2) a.release(); was = !!(p && p.down);
    const pr = t < 1 ? 0 : t < 3 ? ease((t - 1) / 2) * 0.34 : t < 4.4 ? 0.34 : t < 6.4 ? 0.34 + 0.38 * ease((t - 4.4) / 2) : t < 7.2 ? 0.72 : Math.min(1, 0.72 + 0.28 * ease((t - 7.2) / 1.8)); if (!again) b.setProgress(pr); if (!done && t > 9.9) { done = true; b.setState('done'); } if (!again && t > 14.2) { again = true; b.setProgress(0); b.setState('loading'); } a.update(1 / fps); b.update(1 / fps); c.update(1 / fps); void hopped;
    ctx.fillStyle = '#FBF6EE'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#1B1730'; ctx.fillRect(490, 0, W - 490, H); a.draw(la.getContext('2d'), 470, 470); ctx.drawImage(la, 10, 35); ctx.save(); ctx.fillStyle = '#272143'; ctx.beginPath(); ctx.roundRect(545, 50, 360, 440, 28); ctx.fill(); ctx.restore(); b.draw(lb.getContext('2d'), 340, 340); ctx.drawImage(lb, 555, 58);
    ctx.textAlign = 'center'; ctx.fillStyle = '#F3EEFF'; ctx.font = '600 24px Inter, sans-serif'; ctx.fillText(b.state === 'done' ? 'All set' : 'Exporting your video', 725, 418); ctx.fillStyle = '#A9A0D0'; ctx.font = '500 19px Inter, sans-serif'; ctx.fillText(b.state === 'done' ? 'Ready to share' : Math.round((b.progress || 0) * 100) + '%', 725, 450);
    c.draw(lc.getContext('2d'), 56, 56); ctx.drawImage(lc, 150, 472); ctx.textAlign = 'left'; ctx.fillStyle = '#7A7364'; ctx.font = '500 19px Inter, sans-serif'; ctx.fillText('Small enough for a row', 214, 506); if (p) cursor(ctx, p.x, p.y, p.down); yield { t, canvas };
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
