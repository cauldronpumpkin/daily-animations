// Renders a scripted demo of <silk-ribbons> (same scene engine, same canvas drawing) to MP4 or stills.
//   node preview.js out.mp4 [fps] [width] [height]   |   node preview.js --stills dir t1 t2 ...
//   node preview.js --loop out.mp4 [fps] [theme]      (one seamless 12-second loop, no pointer)
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./silk-ribbons.js');

const DUR = 18;
const THEMES = [[0, 'ink'], [9.5, 'paper'], [14, 'aurora']];
const GUSTS = [[7.2, 0.62, 0.55], [12.2, 0.35, 0.45]];
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
function pointerAt(t, W, H) { // a slow pass through the ribbons
  if (t < 2.5 || t > 7.6) return null;
  const u = ease((t - 2.5) / 4.6); return [W * (0.12 + 0.6 * u), H * (0.75 - 0.3 * u + 0.08 * Math.sin(u * 6))];
}
function chips(ctx, W, H, state, light) {
  const names = ['ink', 'paper', 'aurora'];
  ctx.font = '500 22px Inter, sans-serif'; ctx.textBaseline = 'middle';
  const pad = 18, gap = 10, ws = names.map(n => ctx.measureText(n).width + pad * 2);
  let x = (W - ws.reduce((a, b) => a + b, 0) - gap * 2) / 2; const y = H - 44;
  names.forEach((n, i) => {
    const on = n === state; ctx.fillStyle = on ? (light ? 'rgba(31,42,68,0.9)' : 'rgba(255,244,226,0.9)') : (light ? 'rgba(31,42,68,0.12)' : 'rgba(0,0,0,0.35)');
    ctx.beginPath(); ctx.roundRect(x, y - 20, ws[i], 40, 20); ctx.fill();
    ctx.fillStyle = on ? (light ? '#F6F0E4' : '#17131A') : (light ? 'rgba(31,42,68,0.8)' : 'rgba(255,255,255,0.8)'); ctx.fillText(n, x + pad, y + 1); x += ws[i] + gap;
  });
}
function cursor(ctx, p, t) {
  if (!p) return;
  for (const [tt] of GUSTS) { const k = (t - tt) / 0.5; if (k > 0 && k < 1) { ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - k)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p[0], p[1], 8 + k * 40, 0, Math.PI * 2); ctx.stroke(); } }
  ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(1.4, 1.4);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#17131A'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
function* frames(fps, W, H, loopTheme) {
  const scene = new Scene({ makeCanvas: (w, h) => createCanvas(w, h), theme: loopTheme || 'ink' });
  scene.resize(W, H, 1);
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  const dur = loopTheme ? scene.period : DUR;
  let ti = 0, gi = 0;
  for (let f = 0; f < Math.round(dur * fps); f++) {
    const t = f / fps; let p = null;
    if (!loopTheme) {
      while (ti < THEMES.length && t >= THEMES[ti][0]) scene.setTheme(THEMES[ti++][1]);
      p = pointerAt(t, W, H); if (p) scene.setPointer(p[0], p[1]); else scene.clearPointer();
      while (gi < GUSTS.length && t >= GUSTS[gi][0]) { const [, gx, gy] = GUSTS[gi++]; scene.gust(gx * W, gy * H); }
      if (t >= 7.0 && t < 7.8) p = [W * 0.62, H * 0.55]; if (t >= 11.6 && t < 12.8) p = [W * 0.35, H * 0.45];
    }
    if (f > 0) scene.update(1 / fps);
    ctx.setTransform(1, 0, 0, 1, 0, 0); scene.draw(ctx);
    if (!loopTheme) { chips(ctx, W, H, scene.theme, scene.theme === 'paper'); cursor(ctx, p, t); }
    yield { t, canvas };
  }
}
async function main() {
  const a = process.argv.slice(2);
  if (a[0] === '--stills') {
    const dir = a[1]; fs.mkdirSync(dir, { recursive: true }); const want = a.slice(2).map(Number), fps = 30;
    const W = +(process.env.W || 960), H = +(process.env.H || 720);
    for (const { t, canvas } of frames(fps, W, H, process.env.LOOP)) { const hit = want.find(w => Math.abs(w - t) < 0.5 / fps); if (hit != null) fs.writeFileSync(`${dir}/t${hit}.png`, canvas.toBuffer('image/png')); if (t > Math.max(...want)) break; }
    return;
  }
  const loop = a[0] === '--loop'; if (loop) a.shift();
  const out = a[0] || 'out.mp4', fps = +(a[1] || 30), W = loop ? 720 : +(a[2] || 960), H = loop ? 720 : +(a[3] || 720);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', out], { stdio: ['pipe', 'ignore', 'inherit'] });
  for (const { canvas } of frames(fps, W, H, loop ? (a[2] || 'ink') : null)) {
    const buf = Buffer.from(canvas.getContext('2d').getImageData(0, 0, W, H).data.buffer);
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r));
}
main();
