import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import ts from 'typescript';
const source = readFileSync(new URL('../src/lib/hero-performance.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { allowsHero3D } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
const desktop = { width: 1440, reducedMotion: false, saveData: false };
test('3D stays available on a capable desktop but avoids mobile downloads', () => {
  assert.equal(allowsHero3D(desktop), true);
  for (const width of [320, 390, 768, 1023]) assert.equal(allowsHero3D({ ...desktop, width }), false);
});
test('reduced motion, data saver and slow connections avoid large 3D assets', () => {
  assert.equal(allowsHero3D({ ...desktop, reducedMotion: true }), false);
  assert.equal(allowsHero3D({ ...desktop, saveData: true }), false);
  for (const effectiveType of ['slow-2g', '2g', '3g']) assert.equal(allowsHero3D({ ...desktop, effectiveType }), false);
  assert.equal(allowsHero3D({ ...desktop, effectiveType: '4g' }), true);
});

test('responsive hero posters retain transparency and aspect ratio with a bounded transfer size', async () => {
  let original = 0, optimized = 0;
  for (const name of ['mercedes', 'bentley', 'rolls', 'porsche']) {
    original += readFileSync(new URL(`../public/images/hero-light-3d/assets/${name}.png`, import.meta.url)).length;
    for (const width of [640, 960, 1440]) {
      const bytes = readFileSync(new URL(`../public/images/hero-light-3d/assets/${name}-${width}.webp`, import.meta.url));
      const metadata = await sharp(bytes).metadata();
      assert.equal(metadata.width, width); assert.equal(metadata.height, width / 2);
      assert.equal(metadata.hasAlpha, true); assert.equal(metadata.format, 'webp');
      assert.ok(bytes.length < 220_000);
      if (width === 1440) optimized += bytes.length;
    }
  }
  assert.ok(optimized < original * .12, 'Desktop posters should transfer at least 88% fewer bytes.');
});
