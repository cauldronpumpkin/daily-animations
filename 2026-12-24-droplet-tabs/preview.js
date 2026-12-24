// Renders a scripted demo of <droplet-tabs> (same scene engine, same SVG) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas, Image } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./droplet-tabs.js');

const W = 960, H = 540, DUR = 14;
// a phone screen on the left whose page follows the tabs, and the same bar in other colours on the right
const PH = { x: 92, y: 34, w: 330, h: 520 };
const TAPS = [[1.4, 2], [3.0, 1], [4.6, 3], [6.2, 0]], DRAG = [8.0, 9.5, 0, 3]; // [time, tab]; then the ball is dragged from tab 0 to tab 3
const TAPS2 = [[2.2, 1], [3.8, 4], [5.6, 2], [7.4, 0], [9.6, 3], [11.6, 1]];
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a, b, t) => a + (b - a) * t;
function cursor(ctx, x, y, down) {
  ctx.save(); ctx.translate(x, y); ctx.scale(down ? 1.25 : 1.45, down ? 1.25 : 1.45);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2B2440'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
function page(ctx, x, y, w, i, a) { // simple blocks standing in for app content
  ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y + (1 - a) * 14); const tint = ['#FFD9CF', '#D9E4FF', '#FFE6B8', '#D6F0DF'][i];
  ctx.fillStyle = '#211D3F'; ctx.font = '700 26px Inter, sans-serif'; ctx.fillText(['Home', 'Search', 'Saved', 'You'][i], 0, 0); const R = (X, Y, w2, h2, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(X, Y, w2, h2, r); ctx.fill(); };
  if (i === 0) { R(0, 24, w, 140, 18, tint); for (let k = 0; k < 2; k++) R(k * (w / 2 + 6), 178, w / 2 - 6, 96, 16, '#F1ECE6'); R(0, 288, w * 0.7, 14, 7, '#E6E0D8'); }
  if (i === 1) { R(0, 24, w, 44, 22, '#F1ECE6'); for (let k = 0; k < 6; k++) R((k % 3) * (w / 3 + 3), 84 + (k > 2 ? 106 : 0), w / 3 - 6, 94, 14, tint); }
  if (i === 2) for (let k = 0; k < 3; k++) { R(0, 26 + k * 92, 78, 78, 16, tint); R(94, 40 + k * 92, w - 130, 14, 7, '#E6E0D8'); R(94, 66 + k * 92, w - 170, 12, 6, '#F1ECE6'); }
  if (i === 3) { ctx.fillStyle = tint; ctx.beginPath(); ctx.arc(w / 2, 86, 52, 0, 7); ctx.fill(); R(w / 2 - 60, 156, 120, 16, 8, '#E6E0D8'); for (let k = 0; k < 3; k++) R(0, 196 + k * 50, w, 40, 14, '#F1ECE6'); }
  ctx.restore();
}
function* frames(fps) {
  const s = new Scene({ W: PH.w, H: 84, badges: [2] });
  const two = [new Scene({ items: 'play:Watch, calendar:Plan, plus:New, chat:Chat, user:Me', W: 420, H: 90, badges: [3], colors: { ball: '#0E9A77', bar: '#FFFFFF', icon: '#77728F', on: '#FFFFFF', label: '#2B2440', badge: '#E2453A' } }), new Scene({ items: 'bag:Shop, star:Best, bell:News', W: 420, H: 90, colors: { ball: '#FFC24B', bar: '#C23A5E', icon: '#F0A5B7', on: '#6B1730', label: '#FFFFFF' } })];
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), show = [1, 0, 0, 0]; let ti = 0, t2 = 0, dragging = false;
  const barY = PH.y + PH.h - 84 - 58;
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps; let cx = null, cy = barY + 58, down = false;
    while (ti < TAPS.length && t >= TAPS[ti][0]) { s.setPress(null); s.select(TAPS[ti++][1]); if (ti > 2) s.setBadges([]); }
    while (t2 < TAPS2.length && t >= TAPS2[t2][0]) { const i = TAPS2[t2++][1]; two[0].select(i); two[1].select(i % 3); }
    const nx = TAPS.findIndex(a => a[0] >= t - 0.25);
    if (nx >= 0 && t > 0.5) { const from = nx ? s.tx(TAPS[nx - 1][1]) : s.tx(1), a = TAPS[nx], u = ease(Math.min(1, Math.max(0, (t - (a[0] - 0.9)) / 0.75))); cx = lerp(from, s.tx(a[1]), u); down = Math.abs(t - a[0] + 0.05) < 0.07; if (down && t < a[0]) s.setPress(a[1]); }
    else if (t > 6.4 && t < DRAG[1] + 0.8) { const u = ease(Math.min(1, Math.max(0, (t - DRAG[0]) / (DRAG[1] - DRAG[0])))); cx = lerp(s.tx(0), s.tx(3), u); down = t >= DRAG[0] && t < DRAG[1]; if (down) { s.setDrag(cx); dragging = true; } else if (dragging) { dragging = false; s.setDrag(null); s.select(3); } }
    s.update(1 / fps); two.forEach(o => o.update(1 / fps)); show.forEach((v, i) => { show[i] += ((i === s.active ? 1 : 0) - v) * (1 - Math.exp(-(i === s.active ? 9 : 20) / fps)); });
    ctx.fillStyle = '#F6EFE8'; ctx.fillRect(0, 0, W, H); ctx.save(); ctx.shadowColor = 'rgba(60,40,80,0.18)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(PH.x - 14, PH.y, PH.w + 28, PH.h + 60, 40); ctx.fill(); ctx.restore();
    show.forEach((a, i) => { if (a > 0.01) page(ctx, PH.x + 10, PH.y + 54, PH.w - 20, i, a); });
    const put = (o, x, y, w, h) => { const img = new Image(); img.src = Buffer.from(o.svg()); ctx.drawImage(img, x, y, w, h); };
    put(s, PH.x, barY, PH.w, 84); ctx.fillStyle = '#E3DCF0'; ctx.beginPath(); ctx.roundRect(500, 96, 420, 158, 26); ctx.fill(); put(two[0], 516, 140, 388, 90); ctx.fillStyle = '#FBDDE3'; ctx.beginPath(); ctx.roundRect(500, 286, 420, 158, 26); ctx.fill(); put(two[1], 516, 330, 388, 90);
    if (cx != null) cursor(ctx, PH.x + cx * s.u, cy, down);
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
