// Renders a scripted demo of <zip-confirm> (same scene engine, same canvas drawing) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./zip-confirm.js');

const W = 960, H = 540, DUR = 15.5;
const ease = x => { x = Math.min(1, Math.max(0, x)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const lerp = (a, b, t) => a + (b - a) * t;
function cursor(ctx, x, y, down) {
  ctx.save(); ctx.translate(x, y); ctx.scale(down ? 1.25 : 1.45, down ? 1.25 : 1.45);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2B2440'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
// pointer path: [time, x, y, button down]
function pointer(keys, t) { for (let i = 1; i < keys.length; i++) if (t >= keys[i - 1][0] && t < keys[i][0]) { const a = keys[i - 1], b = keys[i]; if (a[1] == null || b[1] == null) return null; const u = ease((t - a[0]) / (b[0] - a[0])); return { x: lerp(a[1], b[1], u), y: lerp(a[2], b[2], u), down: !!a[3] }; } return null; }

const X0 = 176, BW = 608, BH = 152, BY = 322, A = X0 + 58, B = X0 + BW - 40, Y = BY + 66;
const KEYS = [[1.6, 720, 500], [2.6, A, Y, 1], [2.9, A, Y + 4, 1], [4.0, A + 210, Y + 10, 0], [4.35, A + 214, Y + 16, 0], [5.5, A, Y, 1], [5.7, A, Y + 3, 1], [7.0, B, Y + 8, 1], [7.1, B, Y + 8, 0], [8.2, 760, 500, 0], [8.3, null]];
function* frames(fps) {
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), big = new Scene({ labels: { idle: 'Slide to pay $24.00', done: 'Paid' } }), layer = createCanvas(BW, BH), mk = (o, w, h) => ({ s: new Scene(o), l: createCanvas(w, h), w, h });
  const small = [mk({ fabric: '#263B73', lining: '#FFD23F', metal: '#D9DEE8', labels: { idle: 'Slide to unlock', done: 'Unlocked' }, hint: false }, 270, 74), mk({ fabric: '#F6EFE4', lining: '#1E9E6A', metal: '#C9CFDA', labels: { idle: 'Slide to join', done: "You're in" }, hint: false }, 270, 74), mk({ fabric: '#8C2F4B', lining: '#FFC2CF', metal: '#E8C68A', labels: { idle: 'Slide to delete', done: 'Deleted' }, hint: false }, 270, 74)]; let was = false, paid = 0, reset = false; const sc = BH / 88 * 0.97;
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps, p = pointer(KEYS, t), at = p && [(p.x - X0 - BW / 2) / sc, (p.y - BY - BH / 2) / sc];
    if (p) { big.setHover(big.hits(at[0], at[1]) && !p.down); if (p.down && !was) big.take(at[0], at[1]); else if (p.down) big.move(at[0], at[1]); else if (was) big.drop(); was = p.down; } else big.setHover(false);
    if (big.update(1 / fps)) { big.setState('confirming'); paid = t + 1.5; } if (paid && t > paid) { paid = 0; big.setState('done'); } if (!reset && t > 12.6) { reset = true; big.setState('idle'); }
    small.forEach((o, i) => { const t0 = 9.6 + i * 0.35; if (!o.go && t > t0) { o.go = true; o.s.unzip(); } if (o.s.update(1 / fps)) o.s.setState('done'); if (!o.back && t > 13 + i * 0.2) { o.back = true; o.s.setState('idle'); } });
    ctx.fillStyle = '#EDE6DA'; ctx.fillRect(0, 0, W, H); ctx.save(); ctx.shadowColor = 'rgba(80,60,30,0.16)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12; ctx.fillStyle = '#FFFDF8'; ctx.beginPath(); ctx.roundRect(140, 18, 680, 402, 30); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#2C2A22'; ctx.font = '600 25px Inter, sans-serif'; ctx.fillText('Your order', 184, 78); ctx.font = '500 20px Inter, sans-serif'; [['Field jacket patch', '$18.00'], ['Two spare zipper pulls', '$6.00']].forEach(([a, b], i) => { ctx.fillStyle = '#6E6A5C'; ctx.textAlign = 'left'; ctx.fillText(a, 184, 126 + i * 36); ctx.textAlign = 'right'; ctx.fillText(b, 776, 126 + i * 36); });
    ctx.strokeStyle = '#E8E1D2'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(184, 186); ctx.lineTo(776, 186); ctx.stroke(); ctx.fillStyle = '#2C2A22'; ctx.font = '600 22px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('Total', 184, 224); ctx.textAlign = 'right'; ctx.fillText('$24.00', 776, 224); ctx.textAlign = 'left';
    ctx.save(); ctx.translate(0, -76); big.draw(layer.getContext('2d'), BW, BH); ctx.drawImage(layer, X0, BY); small.forEach((o, i) => { o.s.draw(o.l.getContext('2d'), o.w, o.h); }); ctx.restore();
    small.forEach((o, i) => ctx.drawImage(o.l, 60 + i * 285, 444)); if (p) cursor(ctx, p.x, p.y - 76, p.down); yield { t, canvas };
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
