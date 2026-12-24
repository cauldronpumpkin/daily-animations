// Renders a scripted demo of <inky-octopus> (same scene engine, same canvas drawing) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene, VIEW, CY } = require('./inky-octopus.js');

const W = 720, H = 720, DUR = 20, BOX = 640;
// pointer path in drawing units: [time, x, y]
const KEYS = [[2.0, 150, -70], [3.2, 96, 10], [4.4, 74, 44], [5.4, 20, -30], [6.2, 16, -26]], PET = [9.4, 12.2]; // then it strokes the head
const POKE = 6.0, LEAVE = 6.5, SLEEP = 14.0, WAKE = 17.8;
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a, b, t) => a + (b - a) * t;
function cursor(ctx, x, y, down) {
  ctx.save(); ctx.translate(x, y); ctx.scale(down ? 1.25 : 1.45, down ? 1.25 : 1.45);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2B2440'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
function pointer(t) {
  if (t >= KEYS[0][0] && t < LEAVE) { for (let i = 1; i < KEYS.length; i++) if (t <= KEYS[i][0]) { const [a, x, y] = KEYS[i - 1], [b, X, Y] = KEYS[i], u = ease((t - a) / (b - a)); return [lerp(x, X, u), lerp(y, Y, u)]; } return KEYS[KEYS.length - 1].slice(1); }
  if (t > PET[0] - 1 && t < PET[1] + 0.8) { const inn = ease(Math.min(1, (t - PET[0] + 1) / 0.9)), out = ease(Math.max(0, (t - PET[1]) / 0.8)), s = t > PET[0] ? Math.sin((t - PET[0]) * 6.4) : 0; return [lerp(140, 0, inn) + s * 24 + out * 150, lerp(-90, -44, inn) - Math.abs(s) * 5 - out * 50]; }
  return null;
}
function sea(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1D6F80'); g.addColorStop(1, '#0A2A3E'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 4; i++) { const x = 90 + i * 190 + Math.sin(t * 0.3 + i) * 24, r = ctx.createLinearGradient(0, 0, 0, H * 0.9); r.addColorStop(0, 'rgba(190,240,240,0.10)'); r.addColorStop(1, 'rgba(190,240,240,0)'); ctx.fillStyle = r; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 70, 0); ctx.lineTo(x - 40, H); ctx.lineTo(x - 210, H); ctx.closePath(); ctx.fill(); }
}
function* frames(fps) {
  const s = new Scene({ sleepAfter: 0 }), canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), layer = createCanvas(BOX, BOX); let poked = false, slept = false, woke = false;
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps, p = pointer(t); if (p) s.setPointer(p[0], p[1]); else if (s.ptr) s.clearPointer();
    if (!poked && t >= POKE) { poked = true; s.poke(p[0], p[1]); } if (!slept && t >= SLEEP) { slept = true; s.sleep(); } if (!woke && t >= WAKE) { woke = true; s.wake(); }
    s.update(1 / fps); sea(ctx, t); s.draw(layer.getContext('2d'), BOX, BOX); ctx.drawImage(layer, (W - BOX) / 2, 20);
    ctx.font = '500 22px Inter, sans-serif'; const w = ctx.measureText(s.mood).width + 36; ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.roundRect((W - w) / 2, H - 62, w, 40, 20); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillText(s.mood, (W - w) / 2 + 18, H - 34);
    const S = BOX / VIEW; if (p) cursor(ctx, W / 2 + p[0] * S, 20 + BOX / 2 + (p[1] - CY) * S, Math.abs(t - POKE) < 0.1);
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
