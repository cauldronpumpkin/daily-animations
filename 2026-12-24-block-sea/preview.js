// Renders a scripted demo of <block-sea> (same scene engine, same canvas drawing) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene, N } = require('./block-sea.js');

const W = 960, H = 720, DUR = 20;
const TAPS = [[2.4, 9.6, 10.4], [5.6, 10.6, 4.0], [11.0, 4.6, 10.2], [16.2, 10.6, 9.0]], THEMES = [[8.0, 'dusk'], [13.0, 'midnight']]; // [time, x, y] on the water
const BG = { lagoon: ['#F2FBFA', '#CFEFF0'], dusk: ['#FFEBD9', '#F6BFB4'], midnight: ['#0B1033', '#1B2350'] };
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a, b, t) => a + (b - a) * t;
function cursor(ctx, x, y, down) {
  ctx.save(); ctx.translate(x, y); ctx.scale(down ? 1.25 : 1.45, down ? 1.25 : 1.45);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2B2440'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function* frames(fps) {
  const s = new Scene({}), canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), layer = createCanvas(W, H), bg = BG.lagoon.map(hex); let ti = 0, hi = 0;
  const S = Math.min(W / 29.4, H / 22.6), at = (x, y) => [W / 2 + (x - y) * S, H / 2 + ((x + y) / 2 - 6.15) * S];
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps; while (hi < THEMES.length && t >= THEMES[hi][0]) s.setTheme(THEMES[hi++][1]);
    while (ti < TAPS.length && t >= TAPS[ti][0]) { const [, x, y] = TAPS[ti++]; s.splash(x, y); s.sailTo(x, y); }
    const near = TAPS.find(a => t > a[0] - 1.1 && t < a[0] + 0.6); let cur = null; if (near) { const u = ease(Math.min(1, (t - near[0] + 1.1) / 0.95)), x = near[1] + (1 - u) * 3, y = near[2] + (1 - u) * 1.5; cur = at(x, y); s.setPointer(t < near[0] ? [Math.min(N, x), Math.min(N, y)] : null); } else s.setPointer(null);
    s.update(1 / fps); const k = 1 - Math.exp(-2.6 / fps), g = ctx.createLinearGradient(0, 0, 0, H); BG[s.theme].map(hex).forEach((c, i) => { bg[i] = bg[i].map((v, j) => lerp(v, c[j], k)); g.addColorStop(i, `rgb(${bg[i].map(v => v | 0).join(',')})`); });
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); s.draw(layer.getContext('2d'), W, H); ctx.drawImage(layer, 0, 0); if (cur) cursor(ctx, cur[0], cur[1], Math.abs(t - near[0]) < 0.1);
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
