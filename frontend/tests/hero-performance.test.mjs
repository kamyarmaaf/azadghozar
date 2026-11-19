import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
