import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/seo.ts', import.meta.url), 'utf8');
const rendered = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { resolveSeo, serializeJsonLd, isContentSeo, isSeoDetailPath, isPrivateSeoPath } = await import(`data:text/javascript,${encodeURIComponent(rendered)}`);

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

test('all marketplace detail routes are recognized while private editors stay private', () => {
  for (const path of ['/cars/4', '/galleries/نمایشگاه', '/agencies/importer', '/dealerships/importer', '/brands/toyota', '/auctions/8', '/magazine/guide', '/videos/lesson']) assert.equal(isSeoDetailPath(path), true, path);
  for (const path of ['/cars', '/auctions', '/brands', '/galleries', '/cars/4/edit', '/auctions/profiles/4']) assert.equal(isSeoDetailPath(path), false, path);
  for (const path of ['/dashboard/admin/content', '/organization/cases', '/wallet', '/auctions/preview', '/cars/4/edit']) assert.equal(isPrivateSeoPath(path), true, path);
});

test('marketplace entity IDs and logos resolve to the frontend origin without changing literal text', () => {
  const result = resolveSeo({ canonical: '/galleries/example', json_ld: [{ '@id': '/galleries/example#business', logo: '/media/logo.jpg', name: '/literal name', image: ['/media/cover.jpg'] }] }, 'https://public.example');
  assert.equal(result.json_ld[0]['@id'], 'https://public.example/galleries/example#business'); assert.equal(result.json_ld[0].logo, 'https://public.example/media/logo.jpg');
  assert.equal(result.json_ld[0].image[0], 'https://public.example/media/cover.jpg'); assert.equal(result.json_ld[0].name, '/literal name');
});

test('website metadata is accepted while incomplete error payloads are rejected', () => {
  const good = { title: 'خودرو', description: 'شرح', canonical: '/cars/4', robots: 'index, follow', og_title: 'عنوان', og_description: 'شرح', og_image: '', image_alt: '', og_type: 'website', json_ld: [] };
  assert.equal(isContentSeo(good), true); assert.equal(isContentSeo({ detail: 'Not found' }), false); assert.equal(isContentSeo({ ...good, json_ld: null }), false);
});
