const { createCanvas } = require('@napi-rs/canvas');
const fs = require('fs');
const scene = require(process.argv[2]);
const out = process.argv[3];
const times = process.argv.slice(4).map(Number);
fs.mkdirSync(out, { recursive: true });
for (const t of times) {
  const c = createCanvas(scene.W, scene.H), ctx = c.getContext('2d');
  scene.draw(ctx, t);
  fs.writeFileSync(`${out}/t${t.toFixed(2)}.png`, c.toBuffer('image/png'));
}
