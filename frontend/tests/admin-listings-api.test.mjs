import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function harness(handler) {
  const calls = [], exports = {}; let session = 'synthetic-admin-a';
  const source = readFileSync(new URL('../src/lib/admin-listings-api.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, { exports, URLSearchParams, require: () => ({ getAuthSessionVersion: () => session, apiRequest: async (path, options) => { calls.push({ path, ...options }); return handler(path, options); } }) });
  return { api: exports, calls, switchAccount() { session = 'synthetic-admin-b'; } };
}
const empty = { results: [], next: null, previous: null };
test('admin list sends server filters and one opaque cursor with an authenticated uncached abortable read', async () => {
  const env = harness(() => empty), signal = new AbortController().signal;
  await env.api.fetchAdminManagedListings({ q: 'Toyota تهران', status: 'active', ordering: 'oldest', cursor: 'opaque+cursor' }, signal);
  const url = new URL(env.calls[0].path, 'https://synthetic.invalid');
  assert.equal(url.pathname, '/catalog/listings/admin-list/');
  assert.equal(url.searchParams.get('q'), 'Toyota تهران'); assert.equal(url.searchParams.get('status'), 'active');
  assert.equal(url.searchParams.get('ordering'), 'oldest'); assert.equal(url.searchParams.get('cursor'), 'opaque+cursor');
  assert.equal(env.calls.length, 1); assert.equal(env.calls[0].signal, signal); assert.equal(env.calls[0].authenticated, true); assert.equal(env.calls[0].cache, 'no-store');
});
test('all-status queries omit the status filter instead of restricting to the pending queue', async () => {
  const env = harness(() => empty);
  await env.api.fetchAdminManagedListings({ q: '', status: '', ordering: 'newest', cursor: null }, new AbortController().signal);
  assert.equal(env.calls[0].path, '/catalog/listings/admin-list/?ordering=newest');
});
test('a malformed admin response is a read error instead of an empty page', async () => {
  const env = harness(() => ({ detail: 'invalid upstream' }));
  await assert.rejects(env.api.fetchAdminManagedListings({ q: '', status: '', ordering: 'newest', cursor: null }, new AbortController().signal), /پاسخ فهرست مدیریت/);
});
test('old-account replies cannot populate admin listing data', async () => {
  let resolve; const env = harness(() => new Promise(done => { resolve = done; }));
  const reading = env.api.fetchAdminManagedListings({ q: '', status: '', ordering: 'newest', cursor: null }, new AbortController().signal);
  env.switchAccount(); resolve(empty);
  await assert.rejects(reading, /حساب مدیر تغییر کرده/);
});
test('decisions carry the exact reviewed version and reason without changing the timestamp precision', async () => {
  const env = harness(() => ({ id: 77 }));
  const body = { expected_updated_at: '2026-11-27T00:00:00.123456Z', reason: 'دلیل تصمیم', campaign: 'regular' };
  await env.api.reviewAdminListing(77, 'stop', body);
  assert.equal(env.calls[0].path, '/catalog/listings/77/stop/'); assert.equal(env.calls[0].method, 'POST');
  assert.deepEqual(JSON.parse(env.calls[0].body), body); assert.equal(env.calls[0].authenticated, true);
});
test('wrong-record detail replies are rejected before displaying a management form', async () => {
  const env = harness(() => ({ id: 99, image_files: [] }));
  await assert.rejects(env.api.fetchAdminListingDetail(77, new AbortController().signal), /پاسخ جزئیات/);
});
