// Usage: node render.js <scene.js> <out.mp4> [fps]
const { createCanvas } = require('@napi-rs/canvas');
const { spawn } = require('child_process');
const path = require('path');
const scene = require(path.resolve(process.argv[2]));
const out = process.argv[3], fps = Number(process.argv[4] || 60);
const frames = Math.round(scene.DURATION * fps);
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${scene.W}x${scene.H}`, '-r', String(fps), '-i', '-',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
const canvas = createCanvas(scene.W, scene.H), ctx = canvas.getContext('2d');
(async () => {
  const t0 = Date.now();
  for (let f = 0; f < frames; f++) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    scene.draw(ctx, f / fps);
    const buf = Buffer.from(ctx.getImageData(0, 0, scene.W, scene.H).data.buffer);
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  ff.on('close', code => console.log(`done: ${frames} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s, ffmpeg exit ${code}`));
})();
