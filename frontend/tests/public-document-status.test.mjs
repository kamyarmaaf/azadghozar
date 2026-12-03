import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const seo = {}; vm.runInNewContext(compile('../src/lib/seo.ts'), { exports: seo, URL });
function harness() {
  const exports = {}, calls = []; let result = { status: 200, ok: true, json: async () => ({ available: true }) };
  vm.runInNewContext(compile('../src/lib/public-document-status.ts'), { exports, URL, URLSearchParams, AbortSignal, process: { env: { API_INTERNAL_BASE_URL: 'http://synthetic-backend:8000/api/v1' } }, require: () => seo, fetch: async (url, options) => { calls.push({ url, options }); if (result instanceof Error) throw result; return result; } });
  return { api: exports, calls, respond(value) { result = value; } };
}
test('only a confirmed upstream 404 becomes missing; outages, throttles and malformed bodies never do', async () => {
  const env = harness();
  for (const code of [500, 503, 401, 403, 429]) { env.respond({ status: code, ok: false }); assert.equal(await env.api.publicDocumentStatus('/cars/3', 'http://localhost:3002'), 'unavailable'); }
  env.respond(new Error('network down')); assert.equal(await env.api.publicDocumentStatus('/cars/3', 'http://localhost:3002'), 'unavailable');
  env.respond({ status: 200, ok: true, json: async () => ({ available: false }) }); assert.equal(await env.api.publicDocumentStatus('/cars/3', 'http://localhost:3002'), 'unavailable');
  env.respond({ status: 404, ok: false, json: async () => ({ detail: 'Unknown API route' }) }); assert.equal(await env.api.publicDocumentStatus('/cars/3', 'http://localhost:3002'), 'unavailable');
  env.respond({ status: 404, ok: false, json: async () => ({ available: false }) }); assert.equal(await env.api.publicDocumentStatus('/cars/3', 'http://localhost:3002'), 'missing');
});
test('existence probes are bounded private-header-free GETs with cancellation timeout and no cache', async () => {
  const env = harness(); assert.equal(await env.api.publicDocumentStatus('/galleries/example', 'http://localhost:3002'), 'available');
  const call = env.calls[0]; assert.equal(new URL(call.url).pathname, '/api/v1/content/availability/'); assert.equal(new URL(call.url).searchParams.get('path'), '/galleries/example'); assert.equal(call.options.cache, 'no-store'); assert.equal('headers' in call.options, false); assert(call.options.signal);
});
test('private previews, editors, API routes and list pages never get public probes', async () => {
  const env = harness();
  for (const path of ['/cars', '/cars/3/edit', '/auctions/preview', '/dashboard/admin', '/images/car.jpg', '/api/v1/content/seo/']) assert.equal(await env.api.publicDocumentStatus(path, 'http://localhost:3002'), 'skip');
  assert.equal(env.calls.length, 0);
});
function proxyHarness(status, target = 'standalone') {
  const exports = {}, calls = [];
  const response = { next: options => ({ kind: 'next', options }), rewrite: (url, options) => ({ kind: 'rewrite', url, options }) };
  function NextResponse(body, options) { return { kind: 'response', body, ...options }; } Object.assign(NextResponse, response);
  vm.runInNewContext(compile('../src/proxy.ts'), { exports, process: { env: { NEXT_BUILD_TARGET: target } }, require: name => name === 'next/server' ? { NextResponse } : name.endsWith('/seo') ? seo : { publicDocumentStatus: async (...args) => { calls.push(args); return status; }, unavailableDocumentHtml: () => 'temporary failure' } });
  return { api: exports, calls };
}
const request = (path, method = 'GET') => ({ method, nextUrl: { pathname: path, origin: 'http://localhost:3002', clone: () => new URL('http://localhost:3002' + path + '?utm_source=test') } });
test('proxy rewrites confirmed missing records to the synchronous 404 route without redirecting the URL', async () => {
  const env = proxyHarness('missing'), result = await env.api.proxy(request('/cars/99'));
  assert.equal(result.kind, 'rewrite'); assert.equal(result.url.pathname, '/resource-not-found'); assert.equal(result.url.search, ''); assert.equal(result.options.headers['Cache-Control'], 'no-store'); assert.match(result.options.headers['X-Robots-Tag'], /noindex/);
});
test('proxy emits a real 503 with retry information for failures, including HEAD with no body', async () => {
  const env = proxyHarness('unavailable'), get = await env.api.proxy(request('/galleries/example')), head = await env.api.proxy(request('/galleries/example', 'HEAD'));
  assert.equal(get.status, 503); assert.equal(get.headers['Retry-After'], '30'); assert.equal(head.status, 503); assert.equal(head.body, null);
});
test('valid pages continue and writes/static Django export bypass server probing', async () => {
  const env = proxyHarness('available'); assert.equal((await env.api.proxy(request('/cars/3'))).kind, 'next');
  await env.api.proxy(request('/cars/3', 'POST')); assert.equal(env.calls.length, 1);
  const exported = proxyHarness('missing', 'django'); assert.equal((await exported.api.proxy(request('/cars/3'))).kind, 'next'); assert.equal(exported.calls.length, 0);
});
test('static export keeps TSX pages but omits the server-only proxy convention', () => {
  const source = compile('../next.config.ts');
  for (const target of ['django', 'standalone']) { const exports = {}; vm.runInNewContext(source, { exports, process: { env: { NEXT_BUILD_TARGET: target }, cwd: () => '/synthetic/frontend' } }); const config = exports.default;
    if (target === 'django') { assert(config.pageExtensions.includes('tsx')); assert(!config.pageExtensions.includes('ts')); assert.equal(config.experimental.turbopackFileSystemCacheForBuild, false); } else { assert.equal(config.pageExtensions, undefined); assert.equal(config.experimental, undefined); }
  }
});
