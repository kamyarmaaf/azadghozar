import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/seo.ts', import.meta.url), 'utf8');
const rendered = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { resolveSeo, serializeJsonLd } = await import(`data:text/javascript,${encodeURIComponent(rendered)}`);

test('metadata resolves local canonical and breadcrumb URLs on the public frontend origin', () => {
  const result = resolveSeo({ canonical: '/magazine/guide', og_image: 'http://localhost:8000/media/cover.jpg', json_ld: [{ url: '/magazine/guide', author: { name: '/author text' }, itemListElement: [{ item: '/' }] }] }, 'https://example.com');
  assert.equal(result.canonical, 'https://example.com/magazine/guide');
  assert.equal(result.og_image, 'http://localhost:8000/media/cover.jpg');
  assert.equal(result.json_ld[0].author.name, '/author text');
  assert.equal(result.json_ld[0].itemListElement[0].item, 'https://example.com/');
});

test('JSON-LD cannot terminate its script tag and retains original article text', () => {
  const original = { headline: '</script><img src=x onerror=alert(1)>' };
  const rendered = serializeJsonLd(original);
  assert.ok(!rendered.includes('<'));
  assert.deepEqual(JSON.parse(rendered), original);
});
