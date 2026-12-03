import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function harness(reply) {
  const calls = [], exports = {};
  const source = readFileSync(new URL('../src/lib/listing-api.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, { exports, require: name => name === '@/lib/api' ? {
    apiRequest: async (path, options) => { calls.push({ path, ...options }); return reply; },
  } : {} });
  return { api: exports, calls };
}

test('favorite lists fetch one authenticated uncached page of twelve with cancellation', async () => {
  const env = harness({ count: 100000, next: '?page=2', previous: null, results: [{ listing: { id: 1, brand_name: 'Toyota', model_name: 'Camry' } }] }), signal = new AbortController().signal;
  await env.api.fetchListingFavorites(1, signal);
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].path, '/catalog/favorites/?page_size=12&page=1');
  assert.equal(env.calls[0].signal, signal); assert.equal(env.calls[0].authenticated, true); assert.equal(env.calls[0].cache, 'no-store');
});

test('favorite lists allow a three-item preview and cap large page sizes', async () => {
  const env = harness({ count: 0, results: [], next: null, previous: null });
  await env.api.fetchListingFavorites(1, undefined, 3);
  await env.api.fetchListingFavorites(2, undefined, 10000);
  assert.equal(env.calls[0].path, '/catalog/favorites/?page_size=3&page=1');
  assert.equal(env.calls[1].path, '/catalog/favorites/?page_size=24&page=2');
});

test('heart status checks only deduplicated visible IDs and ignores unrelated response IDs', async () => {
  const env = harness({ favorite_ids: [20, 999] }), signal = new AbortController().signal;
  const ids = await env.api.fetchFavoriteStatuses([10, 20, 20, -1, NaN], signal);
  assert.deepEqual(Array.from(ids), [20]);
  assert.equal(env.calls[0].path, '/catalog/favorites/status/?ids=10,20');
  assert.equal(env.calls[0].signal, signal); assert.equal(env.calls[0].authenticated, true); assert.equal(env.calls[0].cache, 'no-store');
});

test('empty heart sets make no request and oversized sets fail before requesting', async () => {
  const env = harness({ favorite_ids: [] });
  assert.equal((await env.api.fetchFavoriteStatuses([])).length, 0);
  await assert.rejects(env.api.fetchFavoriteStatuses(Array.from({ length: 101 }, (_, index) => index + 1)), /۱۰۰/);
  assert.equal(env.calls.length, 0);
});
