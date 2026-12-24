// Renders a scripted demo of <bloom-rating> (same scene engine, same SVG) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas, Image } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene, VH } = require('./bloom-rating.js');

const W = 960, H = 540, DUR = 15;
const SW = 620, SY = 176; // where the rating is drawn
// pointer path: [time, flower (1..5), down?]; the hand drags from one key to the next while down
const KEYS = [[1.0, 0.2, 0], [1.9, 3, 0], [2.3, 3, 1], [2.42, 3, 0], [4.4, 3.1, 0], [5.0, 2, 0], [5.4, 2, 1], [5.52, 2, 0], [7.2, 2.1, 0], [7.5, 2, 1], [9.0, 5, 1], [9.1, 5, 0], [11.4, 5.4, 0], [12.4, 6.4, 0]];
const WORDS = ['Tap a flower', 'Not for me', 'It was okay', 'Pretty good', 'Really good', 'Loved it!'];
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a, b, t) => a + (b - a) * t;
function hand(t) {
  if (t < KEYS[0][0] || t > KEYS[KEYS.length - 1][0]) return null;
  for (let i = 1; i < KEYS.length; i++) if (t <= KEYS[i][0]) { const a = KEYS[i - 1], b = KEYS[i]; return { n: lerp(a[1], b[1], ease((t - a[0]) / (b[0] - a[0]))), down: !!a[2], drag: !!(a[2] && b[2]) }; }
}
function cursor(ctx, x, y, down) {
  ctx.save(); ctx.translate(x, y); ctx.scale(down ? 1.25 : 1.45, down ? 1.25 : 1.45);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2B2440'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
function* frames(fps) {
  const scene = new Scene({ value: 0 }), canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  const s = SW / scene.width, X0 = (W - SW) / 2; let was = null;
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps, p = hand(t);
    if (p) {
      const x = 6 + 44 * (p.n - 0.5), n = scene.at(x);
      if (was) scene.brush(x, (x - was.x) * fps);
      if (p.drag) { scene.setHover(null); scene.setPress(n); scene.setValue(n); }
      else if (p.down) scene.setPress(n);
      else { if (was && was.down && !was.drag) { scene.setHover(null); scene.setValue(n); scene.held = t; } scene.setPress(null); if (!(scene.held && t - scene.held < 0.6)) scene.setHover(x > 0 && x < scene.width ? n : null); }
      was = { x, down: p.down, drag: p.drag };
    } else { scene.setHover(null); was = null; }
    scene.update(1 / fps);
    ctx.fillStyle = '#FBF3E7'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#FFFFFF'; ctx.shadowColor = 'rgba(120,80,50,0.14)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 10; ctx.beginPath(); ctx.roundRect(120, 44, W - 240, H - 88, 34); ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.textAlign = 'center'; ctx.font = '600 32px Inter, sans-serif'; ctx.fillStyle = '#2B2440'; ctx.fillText('How was your stay?', W / 2, 116);
    ctx.font = '500 21px Inter, sans-serif'; ctx.fillStyle = '#8A7F92'; ctx.fillText(WORDS[scene.value], W / 2, 462);
    const img = new Image(); img.src = Buffer.from(scene.svg()); ctx.drawImage(img, X0, SY, SW, VH * s);
    if (p) cursor(ctx, X0 + (6 + 44 * (p.n - 0.5)) * s + 6, SY + VH * s * 0.62, p.down);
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
