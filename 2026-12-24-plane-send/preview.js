// Renders a scripted demo of <plane-send> (same scene engine, same SVG) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas, Image } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene, VH } = require('./plane-send.js');

const W = 960, H = 540, DUR = 15.5;
// [time, action]: tap = a click; ok / fail = the app answers
const STEPS = [[1.3, 'tap'], [3.0, 'ok'], [6.2, 'idle'], [8.0, 'tap'], [9.7, 'fail'], [11.6, 'tap'], [12.6, 'ok']];
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a, b, t) => a + (b - a) * t;
function cursor(ctx, x, y, down) {
  ctx.save(); ctx.translate(x, y); ctx.scale(down ? 1.25 : 1.45, down ? 1.25 : 1.45);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2B2440'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
function* frames(fps) {
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d'); ctx.font = '600 18px Inter, sans-serif'; const measure = s => { ctx.font = '600 18px Inter, sans-serif'; return ctx.measureText(s).width; };
  const big = new Scene({ measure }), sm = new Scene({ measure, labels: { idle: 'Post', sent: 'Posted', error: 'Retry' }, colors: { main: '#C2410C' } }); let si = 0, msgs = 0, mo = 0;
  const k = 2.3, bx = W / 2, by = 330;
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps, tap = STEPS.filter(s => s[1] === 'tap').find(s => s[0] >= t - 0.3); let cur = null, down = false;
    if (tap && tap[0] - t < 1.1) { const u = ease(Math.min(1, Math.max(0, (t - tap[0] + 1.1) / 0.8))); cur = [lerp(bx + 260, bx + 20, u), lerp(by + 170, by + 12, u)]; down = t > tap[0] - 0.12 && t < tap[0]; big.setHover(u > 0.75); big.setPress(down); sm.setHover(u > 0.75); sm.setPress(down); } else { big.setHover(false); big.setPress(false); sm.setHover(false); sm.setPress(false); }
    while (si < STEPS.length && t >= STEPS[si][0]) { const a = STEPS[si++][1], s = { tap: 'sending', ok: 'sent', fail: 'error', idle: 'idle' }[a]; for (const o of [big, sm]) { o.setPress(false); o.setState(s); } }
    big.update(1 / fps); sm.update(1 / fps); mo += ((big.state === 'sent' ? 1 : 0) - mo) * (1 - Math.exp(-7 / fps));
    ctx.fillStyle = '#EEF2FF'; ctx.fillRect(0, 0, W, H);
    const put = (o, x, y, z) => { const img = new Image(); img.src = Buffer.from(o.svg()); ctx.drawImage(img, x - o.W * z / 2, y - VH * z / 2, o.W * z, VH * z); };
    ctx.save(); ctx.shadowColor = 'rgba(40,60,140,0.14)'; ctx.shadowBlur = 44; ctx.shadowOffsetY = 12; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(150, 44, W - 300, 400, 34); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#F2F4FB'; ctx.beginPath(); ctx.roundRect(196, 84, W - 392, 132, 20); ctx.fill(); ctx.textAlign = 'left'; ctx.font = '500 24px Inter, sans-serif'; ctx.globalAlpha = 1 - mo; ctx.fillStyle = '#2A3358'; ctx.fillText('Landed safely. Photos tonight,', 224, 134); ctx.fillText('and yes, I found the good bakery.', 224, 170); ctx.globalAlpha = mo; ctx.fillStyle = '#A3ACC9'; ctx.fillText('Write a message', 224, 134); ctx.globalAlpha = 1;
    put(big, bx, by, k); put(sm, W - 120, H - 48, 0.8); ctx.font = '500 17px Inter, sans-serif'; ctx.fillStyle = '#7C87AC'; ctx.textAlign = 'right'; ctx.fillText('Any label, any colour, app size', W - 200, H - 42); ctx.textAlign = 'left';
    if (cur) cursor(ctx, cur[0], cur[1], down);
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
