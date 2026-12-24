// Renders a scripted demo of <orbit-loader> (same scene engine, same canvas drawing) to MP4 or stills.
// Left: a large loader on a dark surface. Right: the same states at app size on a light surface.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./orbit-loader.js');

const W = 960, H = 540, DUR = 18;
// [time, state, progress]
const STEPS = [[0, 'loading', null], [3.6, 'loading', 0], [3.9, 'loading', 0.18], [4.8, 'loading', 0.42], [5.6, 'loading', 0.55], [6.6, 'loading', 0.86], [7.4, 'loading', 1], [7.9, 'success', null], [10.6, 'loading', null], [13, 'error', null], [15.6, 'idle', null]];
function label(ctx, x, y, text, light) {
  ctx.font = '500 20px Inter, sans-serif'; ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 32;
  ctx.fillStyle = light ? 'rgba(20,20,40,0.07)' : 'rgba(255,255,255,0.08)'; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 18, w, 36, 18); ctx.fill();
  ctx.fillStyle = light ? 'rgba(20,20,40,0.75)' : 'rgba(255,255,255,0.8)'; ctx.fillText(text, x - w / 2 + 16, y + 1);
}
function* frames(fps) {
  const big = new Scene({ state: 'loading' }), small = new Scene({ state: 'loading', color: '#5B3DF5', successColor: '#13A86B', errorColor: '#E5484D' });
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  const bigC = createCanvas(380, 380), smallC = createCanvas(120, 120);
  let si = 0;
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps;
    while (si < STEPS.length && t >= STEPS[si][0]) { const [, s, p] = STEPS[si++]; for (const sc of [big, small]) { sc.setProgress(p); sc.setState(s); } }
    big.update(1 / fps); small.update(1 / fps);
    // left: dark
    ctx.fillStyle = '#121327'; ctx.fillRect(0, 0, W / 2, H);
    const g = ctx.createRadialGradient(W / 4, H / 2 - 20, 10, W / 4, H / 2 - 20, 300); g.addColorStop(0, 'rgba(124,92,255,0.12)'); g.addColorStop(1, 'rgba(124,92,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W / 2, H);
    // right: light
    ctx.fillStyle = '#F4F2EC'; ctx.fillRect(W / 2, 0, W / 2, H);
    big.draw(bigC.getContext('2d'), 380, 380); ctx.drawImage(bigC, W / 4 - 190, H / 2 - 210);
    // an app card on the light side
    ctx.fillStyle = '#FFFFFF'; ctx.shadowColor = 'rgba(20,20,40,0.12)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 6; ctx.beginPath(); ctx.roundRect(W * 0.75 - 170, H / 2 - 120, 340, 210, 22); ctx.fill(); ctx.shadowColor = 'transparent';
    small.draw(smallC.getContext('2d'), 120, 120); ctx.drawImage(smallC, W * 0.75 - 60, H / 2 - 100);
    const words = { loading: small.progress != null ? `Uploading ${Math.round(small.shown * 100)}%` : 'Syncing…', success: 'All synced', error: 'Couldn’t sync', idle: 'Up to date' }[small.state];
    ctx.font = '600 20px Inter, sans-serif'; ctx.fillStyle = '#1C1B2E'; ctx.textAlign = 'center'; ctx.fillText(words, W * 0.75, H / 2 + 52); ctx.textAlign = 'left';
    const st = big.state === 'loading' ? (big.progress != null ? 'loading · progress' : 'loading') : big.state;
    label(ctx, W / 4, H - 44, st, false);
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
