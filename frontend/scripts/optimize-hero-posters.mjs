import sharp from 'sharp';
import { stat } from 'node:fs/promises';
const root = 'public/images/hero-light-3d/assets';
let before = 0, after = 0;
for (const name of ['mercedes', 'bentley', 'rolls', 'porsche']) {
  const source = `${root}/${name}.png`;
  before += (await stat(source)).size;
  for (const width of [640, 960, 1440]) {
    const target = `${root}/${name}-${width}.webp`;
    await sharp(source).resize({ width, withoutEnlargement: true }).webp({ quality: 84, effort: 5 }).toFile(target);
    if (width === 1440) after += (await stat(target)).size;
  }
}
console.log(JSON.stringify({ originalBytes: before, desktopBytes: after, reduction: `${Math.round((1 - after / before) * 100)}%` }));
