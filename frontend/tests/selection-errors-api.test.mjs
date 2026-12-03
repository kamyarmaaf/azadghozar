import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function api(handler) {
  const exports = {};
  const source = readFileSync(new URL('../src/lib/listing-api.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, { exports, URLSearchParams, require: name => name === '@/lib/api' ? { apiRequest: handler } : {} });
  return exports;
}
const car = id => ({ id, brand_name: 'Toyota', model_name: 'Camry' });

for (const method of ['fetchListingFavorites', 'fetchComparisonListings', 'fetchComparisonCandidates']) {
  test(`${method} preserves a network failure instead of resolving an empty list`, async () => {
    const offline = new Error('offline');
    const env = api(async () => { throw offline; });
    await assert.rejects(env[method](method === 'fetchComparisonListings' ? [11] : undefined), reason => reason === offline);
  });
}
test('malformed favorites and contradictory empty pages fail explicitly', async () => {
  for (const reply of [null, { detail: 'proxy error' }, { results: [], count: 10, next: null, previous: null }]) {
    await assert.rejects(api(async () => reply).fetchListingFavorites(), /پاسخ فهرست علاقه‌مندی‌ها معتبر نیست/);
  }
});
test('malformed comparison, duplicate IDs and unrelated listings never become an authoritative empty result', async () => {
  for (const reply of [null, { detail: 'proxy error' }, [car(99)], [car(11), car(11)]]) {
    await assert.rejects(api(async () => reply).fetchComparisonListings([11, 22]), /پاسخ اطلاعات مقایسه معتبر نیست/);
  }
});
test('a malformed candidate search response is an error rather than no matches', async () => {
  await assert.rejects(api(async () => ({ detail: 'proxy error' })).fetchComparisonCandidates(), /پاسخ فهرست خودروها معتبر نیست/);
});
test('successful empty responses remain distinct from failed reads', async () => {
  const favorites = await api(async () => ({ count: 0, results: [], next: null, previous: null })).fetchListingFavorites();
  const comparison = await api(async () => []).fetchComparisonListings([11]);
  const candidates = await api(async () => ({ results: [], next: null, previous: null })).fetchComparisonCandidates();
  assert.equal(favorites.count, 0); assert.equal(comparison.length, 0); assert.equal(candidates.results.length, 0);
});
test('comparison retry keeps the requested IDs, cancellation and uncached request options', async () => {
  const calls = [], signal = new AbortController().signal;
  const env = api(async (path, options) => { calls.push({ path, ...options }); if (calls.length === 1) throw new Error('offline'); return [car(11)]; });
  await assert.rejects(env.fetchComparisonListings([11, 22], signal));
  assert.equal((await env.fetchComparisonListings([11, 22], signal)).length, 1);
  assert.equal(calls[0].path, '/catalog/listings/comparison/?ids=11%2C22');
  assert.equal(calls[1].signal, signal); assert.equal(calls[1].cache, 'no-store');
});
