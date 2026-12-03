import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';

function harness(handler) {
  const exports = {}, calls = [];
  const source = readFileSync(new URL('../src/lib/admin-auction-api.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, { exports, URLSearchParams, crypto: { randomUUID }, require: () => ({ managedAuctionRequest: async (path, options) => { calls.push({ path, ...options }); return handler(path, options); } }) });
  return { api: exports, calls };
}
const stamp = '2026-11-27T00:00:00.123456Z';
const body = { listing_id: 30, start_price: '4000000000', min_increment: '50000000', deposit_amount: '20000000', starts_at: '2026-11-29T06:00:00Z', ends_at: '2026-11-30T12:00:00Z', expected_listing_updated_at: stamp };
const configuration = { id: 77, listing_id: 30, listing: { id: 30, updated_at: stamp }, updated_at: stamp };

test('candidate reads send bounded page size, server search, cursor and cancellation', async () => {
  const env = harness(() => ({ results: [], previous: null, next: null })), signal = new AbortController().signal;
  await env.api.getAuctionCandidates({ q: 'Toyota تهران', cursor: 'opaque+next', auctionId: 77 }, signal);
  const url = new URL(env.calls[0].path, 'https://synthetic.invalid');
  assert.equal(url.pathname, '/catalog/auctions/admin/candidates/'); assert.equal(url.searchParams.get('page_size'), '12');
  assert.equal(url.searchParams.get('q'), 'Toyota تهران'); assert.equal(url.searchParams.get('cursor'), 'opaque+next'); assert.equal(url.searchParams.get('auction_id'), '77');
  assert.equal(env.calls[0].signal, signal); assert.equal(env.calls.length, 1);
});
test('malformed candidate responses are explicit errors instead of false empty results', async () => {
  const env = harness(() => ({ detail: 'upstream failed' }));
  await assert.rejects(env.api.getAuctionCandidates({ q: '', cursor: null }, new AbortController().signal), /پاسخ جست‌وجو/);
});
test('draft creation preserves amount and timestamp precision and carries its retry key', async () => {
  const env = harness(() => configuration);
  await env.api.saveAuctionDraft({ ...body, start_price: '1000000000000000000' }, 'synthetic-request-key');
  assert.equal(env.calls[0].path, '/catalog/auctions/admin/'); assert.equal(env.calls[0].method, 'POST');
  assert.equal(env.calls[0].headers['Idempotency-Key'], 'synthetic-request-key');
  const sent = JSON.parse(env.calls[0].body);
  assert.equal(sent.start_price, '1000000000000000000'); assert.equal(sent.expected_listing_updated_at, stamp);
  assert.equal('published' in sent, false);
});
test('editing a draft sends its exact reviewed version to the configuration endpoint', async () => {
  const env = harness(() => configuration);
  await env.api.saveAuctionDraft({ ...body, expected_updated_at: stamp }, 'synthetic-key', 77);
  assert.equal(env.calls[0].path, '/catalog/auctions/admin/77/configuration/'); assert.equal(env.calls[0].method, 'PATCH');
  assert.equal(JSON.parse(env.calls[0].body).expected_updated_at, stamp);
});
test('publication is a distinct confirmed command with both current record versions', async () => {
  const env = harness(() => configuration);
  await env.api.changeAuctionPublication(configuration, 'publish');
  assert.equal(env.calls[0].path, '/catalog/auctions/admin/77/publish/');
  assert.deepEqual(JSON.parse(env.calls[0].body), { expected_updated_at: stamp, expected_listing_updated_at: stamp });
});
test('a wrong-auction configuration response is rejected before editing or publication', async () => {
  const env = harness(() => ({ ...configuration, id: 88 }));
  await assert.rejects(env.api.getAuctionConfiguration(77, new AbortController().signal), /پاسخ تنظیمات/);
});
test('uncertain draft attempts reuse their keys when retried or changed from A to B to A', () => {
  const env = harness(() => {}), attempts = new env.api.AuctionCreationAttempts();
  const a = attempts.keyFor(body), b = attempts.keyFor({ ...body, min_increment: '75000000' });
  assert.notEqual(a, b); assert.equal(attempts.keyFor(body), a);
  assert.equal(attempts.keyFor({ ...body, start_price: '0004000000000', expected_listing_updated_at: '2026-11-27T01:00:00Z' }), a);
});
test('explicit new intent gets a new key while the uncertain-key map stays bounded', () => {
  const env = harness(() => {}), attempts = new env.api.AuctionCreationAttempts();
  const original = attempts.keyFor(body); attempts.clear(); assert.notEqual(attempts.keyFor(body), original);
  for (let index = 1; index < 32; index++) attempts.keyFor({ ...body, listing_id: index + 100 });
  assert.throws(() => attempts.keyFor({ ...body, listing_id: 999 }), /تعداد تلاش/);
});
test('late management responses cannot populate another admin account', async () => {
  const source = readFileSync(new URL('../src/lib/auction-api.ts', import.meta.url), 'utf8'), exports = {};
  let session = 'synthetic-a', resolve;
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, { exports, require: () => ({ getAuthSessionVersion: () => session, apiRequest: () => new Promise(done => { resolve = done; }) }) });
  const reading = exports.getManagedAuctions(1, new AbortController().signal);
  session = 'synthetic-b'; resolve({ results: [], next: null, previous: null });
  await assert.rejects(reading, /حساب مدیر تغییر کرده/);
});
