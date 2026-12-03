import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const transpile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const seoExports = {};
vm.runInNewContext(transpile(readFileSync(new URL('../src/lib/seo.ts', import.meta.url), 'utf8')), { exports: seoExports, URL });
const valid = path => ({ title: 'عنوان اختصاصی ' + path, description: 'شرح واقعی', canonical: path, robots: 'index, follow', og_title: 'اشتراک', og_description: 'توضیح اشتراک', og_image: '/images/brand/azadgozar-icon.png', image_alt: 'نشان', og_type: 'website', json_ld: [{ '@type': 'Car', url: path }] });
function serverHarness() {
  const exports = {}, calls = []; let result, status = 200;
  vm.runInNewContext(transpile(readFileSync(new URL('../src/lib/server-seo.ts', import.meta.url), 'utf8')), {
    exports, URL, URLSearchParams, AbortSignal, process: { env: { API_INTERNAL_BASE_URL: 'http://synthetic-backend:8000/api/v1', NEXT_PUBLIC_SITE_URL: 'https://public.example' } },
    fetch: async (url, options) => { calls.push({ url, options }); return { ok: status === 200, json: async () => result }; },
    require: name => name === 'react' ? { cache: fn => fn } : name === 'next/headers' ? { headers: async () => new Headers({ host: 'localhost:3002' }) } : seoExports,
  });
  return { api: exports, calls, respond(value, code = 200) { result = value; status = code; } };
}

test('Next server fetches all five marketplace metadata types without caching live visibility', async () => {
  const env = serverHarness();
  for (const path of ['/cars/4', '/galleries/example', '/agencies/importer', '/brands/toyota', '/auctions/8']) {
    env.respond(valid(path)); const data = await env.api.readServerSeo(path); assert.equal(data.canonical, 'https://public.example' + path);
    const call = env.calls.at(-1); assert.equal(new URL(call.url).searchParams.get('path'), path); assert.equal(call.options.cache, 'no-store');
    assert.equal(data.json_ld[0].url, 'https://public.example' + path);
  }
});
test('private pages are never sent to the metadata API and unavailable data stays unavailable', async () => {
  const env = serverHarness();
  for (const path of ['/dashboard/admin', '/cars/4/edit', '/auctions/preview', '/organization/cases']) assert.equal(await env.api.readServerSeo(path), null);
  assert.equal(env.calls.length, 0);
  env.respond({ detail: 'Not found' }, 404); assert.equal(await env.api.readServerSeo('/cars/4'), null);
  env.respond({ results: [] }); assert.equal(await env.api.readServerSeo('/cars/4'), null);
});
test('Next metadata includes canonical, robots, website OG, Twitter and real image alt', () => {
  const env = serverHarness(), data = { ...valid('/cars/4'), canonical: 'https://public.example/cars/4', og_image: 'https://public.example/car.jpg' }, metadata = env.api.contentMetadata(data);
  assert.equal(metadata.alternates.canonical, data.canonical); assert.equal(metadata.openGraph.type, 'website'); assert.equal(metadata.openGraph.images[0].alt, data.image_alt);
  assert.equal(metadata.twitter.images[0].url, data.og_image); assert.equal(metadata.robots, 'index, follow');
});
test('catch-all server metadata suppresses private and unavailable details', async () => {
  const exports = {}; let called = 0, available = false;
  const server = { readServerSeo: async path => { called++; return available ? valid(path) : null; }, contentMetadata: data => ({ title: data.title, robots: data.robots }) };
  vm.runInNewContext(transpile(readFileSync(new URL('../src/app/[...path]/page.tsx', import.meta.url), 'utf8')), { exports, require: name => name.includes('server-seo') ? server : name.includes('/seo') ? seoExports : {} });
  assert.equal((await exports.generateMetadata({ params: Promise.resolve({ path: ['dashboard', 'admin'] }) })).robots, 'noindex, nofollow'); assert.equal(called, 0);
  assert.equal((await exports.generateMetadata({ params: Promise.resolve({ path: ['cars', '4'] }) })).robots, 'noindex, nofollow');
  available = true; assert.equal((await exports.generateMetadata({ params: Promise.resolve({ path: ['cars', '4'] }) })).title, 'عنوان اختصاصی /cars/4');
});
