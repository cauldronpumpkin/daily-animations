// Renders a scripted demo of <eclipse-switch> (same scene engine, same SVG) to MP4 or stills.
//   node preview.js out.mp4 [fps]   |   node preview.js --stills dir t1 t2 ...
// Needs @napi-rs/canvas (npm i @napi-rs/canvas) and ffmpeg.
const { createCanvas, Image } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const fs = require('fs');
const { Scene } = require('./eclipse-switch.js');

const W = 960, H = 540, DUR = 14;
const SW = 600, SH = 280, SX = (W - SW) / 2, SY = 110; // where the switch is drawn
// [time, action]: tap toggles; press/release; drag [t0, t1, from, to]
const TAPS = [1.6, 4.2, 6.6, 11.8];
const DRAG = [8.6, 10.2, 1, 0.56]; // drag the moon back to just short of the middle, then let go: it springs back to the moon
const ease = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a, b, t) => a + (b - a) * t;
const knobX = x => SX + (lerp(28, 92, x) / 120) * SW, knobY = SY + (28 / 56) * SH;
function mix(a, b, t) { const p = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)); const x = p(a), y = p(b); return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], t))).join(',')})`; }
function cursor(ctx, x, y, down) {
  ctx.save(); ctx.translate(x, y); ctx.scale(down ? 1.25 : 1.45, down ? 1.25 : 1.45);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.5, 17); ctx.lineTo(9.5, 26); ctx.lineTo(13, 24.5); ctx.lineTo(9, 15.8); ctx.lineTo(16, 15.8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#1C1B2E'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
}
function* frames(fps) {
  const scene = new Scene({ checked: false });
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  let ti = 0, dragging = false;
  for (let f = 0; f < DUR * fps; f++) {
    const t = f / fps; let cx = null, cy = knobY + 30, down = false;
    // pointer path: hover near the knob before each tap
    const next = TAPS.find(tt => tt >= t - 0.3), side = scene.checked ? 1 : 0;
    if (next != null && next - t < 0.9) { cx = knobX(side) + 10; down = Math.abs(t - next) < 0.12 && t >= next - 0.12; }
    if (t >= DRAG[0] - 0.5 && t <= DRAG[1] + 0.4) {
      const u = ease(clamp01((t - DRAG[0]) / (DRAG[1] - DRAG[0]))); cx = knobX(lerp(DRAG[2], DRAG[3], u)) + 10; down = t >= DRAG[0] && t <= DRAG[1];
      if (down) { if (!dragging) { scene.setPress(true); dragging = true; } scene.setDrag(lerp(DRAG[2], DRAG[3], u)); }
      else if (dragging) { dragging = false; scene.setPress(false); scene.setDrag(null); scene.setChecked(scene.x > 0.5); }
    }
    while (ti < TAPS.length && t >= TAPS[ti]) { scene.setChecked(!scene.checked); scene.setPress(false); ti++; }
    if (down && !dragging) scene.setPress(true); else if (!dragging) scene.setPress(false);
    scene.update(1 / fps);
    const n = Math.min(1, Math.max(0, scene.x));
    ctx.fillStyle = mix('#F4F2EC', '#10132A', n); ctx.fillRect(0, 0, W, H);
    ctx.font = '600 30px Inter, sans-serif'; ctx.fillStyle = mix('#1C1B2E', '#EEEEFA', n); ctx.textAlign = 'center';
    ctx.fillText(scene.checked ? 'Dark mode' : 'Light mode', W / 2, 74); ctx.textAlign = 'left';
    const img = new Image(); img.src = Buffer.from(scene.svg()); ctx.drawImage(img, SX, SY, SW, SH);
    if (cx != null) cursor(ctx, cx, cy, down);
    yield { t, canvas };
  }
}
function clamp01(x) { return Math.min(1, Math.max(0, x)); }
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
