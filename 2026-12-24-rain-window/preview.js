// Renders a scripted demo of <rain-window> (same scene engine, same canvas drawing) to MP4 or stills.
//   node preview.js out.mp4 [fps] [width] [height]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./rain-window.js');

const DUR = 18;
const TIMELINE = [[0, 'drizzle'], [3.5, 'rain'], [11, 'storm']];
// a finger drawing a little heart on the fog, then a wipe
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
function heart(u) { const a = u * Math.PI * 2; return [16 * Math.pow(Math.sin(a), 3), -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]; }
function chips(ctx, W, H, state) {
  const names = ['drizzle', 'rain', 'storm'];
  const u = Math.min(1, Math.min(W, H) / 520); // shrink the chips on small renders so they fit
  ctx.font = `500 ${Math.round(22 * u)}px Inter, sans-serif`; ctx.textBaseline = 'middle';
  const pad = 18 * u, gap = 10 * u, ws = names.map(n => ctx.measureText(n).width + pad * 2);
  let x = (W - ws.reduce((a, b) => a + b, 0) - gap * 2) / 2; const y = H - 44 * u;
  names.forEach((n, i) => {
    const on = n === state; ctx.fillStyle = on ? 'rgba(255,214,160,0.9)' : 'rgba(10,10,30,0.45)';
    ctx.beginPath(); ctx.roundRect(x, y - 20 * u, ws[i], 40 * u, 20 * u); ctx.fill();
    ctx.fillStyle = on ? '#1A1D47' : 'rgba(255,255,255,0.8)'; ctx.fillText(n, x + pad, y + 1); x += ws[i] + gap;
  });
}
function finger(ctx, x, y, down) {
  ctx.fillStyle = down ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.3)'; ctx.beginPath(); ctx.arc(x, y, down ? 16 : 18, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
}
function* frames(fps, W, H) {
  const scene = new Scene({ makeCanvas: (w, h) => createCanvas(w, h), weather: 'drizzle', seed: 9 });
  scene.resize(W, H, 1); scene.nextFlash = 2.2;
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  let si = 0, prev = null;
  const cx = W * 0.5, cy = H * 0.42, sc = Math.min(W, H) / 70;
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps;
    while (si < TIMELINE.length && t >= TIMELINE[si][0]) scene.setWeather(TIMELINE[si++][1]);
    let fp = null, down = false;
    if (t >= 4.5 && t < 7.5) { const u = ease((t - 4.5) / 3); const [hx, hy] = heart(u); fp = [cx + hx * sc, cy + hy * sc]; down = true; }
    else if (t >= 7.5 && t < 8.2) { const [hx, hy] = heart(1); fp = [cx + hx * sc, cy + hy * sc + (t - 7.5) * 60]; }
    if (fp && down) { if (prev) scene.stroke(prev[0], prev[1], fp[0], fp[1]); else scene.wipe(fp[0], fp[1]); prev = fp; } else prev = null;
    scene.update(1 / fps);
    ctx.setTransform(1, 0, 0, 1, 0, 0); scene.draw(ctx);
    chips(ctx, W, H, scene.weather); if (fp) finger(ctx, fp[0], fp[1], down);
    yield { t, canvas };
  }
}
async function main() {
  const a = process.argv.slice(2);
  if (a[0] === '--stills') {
    const dir = a[1]; fs.mkdirSync(dir, { recursive: true }); const want = a.slice(2).map(Number), fps = 30;
    const W = +(process.env.W || 960), H = +(process.env.H || 720);
    for (const { t, canvas } of frames(fps, W, H)) { const hit = want.find(w => Math.abs(w - t) < 0.5 / fps); if (hit != null) fs.writeFileSync(`${dir}/t${hit}.png`, canvas.toBuffer('image/png')); if (t > Math.max(...want)) break; }
    return;
  }
  const out = a[0] || 'out.mp4', fps = +(a[1] || 30), W = +(a[2] || 960), H = +(a[3] || 720);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', out], { stdio: ['pipe', 'ignore', 'inherit'] });
  for (const { canvas } of frames(fps, W, H)) {
    const buf = Buffer.from(canvas.getContext('2d').getImageData(0, 0, W, H).data.buffer);
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r));
}
main();
