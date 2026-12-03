import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function client(handler) {
  const calls = [], exports = {}; let session = 1;
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/point-rewards-api.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, URL, URLSearchParams, Error, require: () => ({ API_BASE_URL: 'http://localhost:8000/api/v1', getAuthSessionVersion: () => session, apiRequest: async (path, options) => { calls.push({ path, options }); return handler ? handler() : {}; } }) });
  return { api: exports.pointRewardsApi, cursor: exports.rewardCursor, calls, changeSession: () => { session++; } };
}
test('redemption sends explicit cost, confirmation and a stable retry key privately', async () => {
  const c = client(); await c.api.redeem('boost', 10, 'retry-key', 42);
  assert.equal(c.calls[0].path, '/auth/referrals/rewards/redeem/');
  assert.equal(c.calls[0].options.authenticated, true); assert.equal(c.calls[0].options.cache, 'no-store');
  assert.equal(c.calls[0].options.headers['Idempotency-Key'], 'retry-key');
  assert.deepEqual(JSON.parse(c.calls[0].options.body), { kind: 'boost', expected_cost: 10, listing_id: 42, confirmed: true });
});
test('credit requests cannot carry a previous listing selection', async () => {
  const c = client(); await c.api.redeem('listing_credit', 20, 'credit-key');
  assert.ok(!('listing_id' in JSON.parse(c.calls[0].options.body)));
});
test('pagination extracts only a bounded cursor and reads a fixed local endpoint', async () => {
  const c = client(), signal = new AbortController().signal;
  const cursor = c.cursor('https://untrusted.example/api/v1/auth/referrals/rewards/targets/?cursor=opaque%2Bvalue', 'targets');
  await c.api.targets(cursor, 'کیا & تویوتا', signal);
  assert.ok(c.calls[0].path.startsWith('/auth/referrals/rewards/targets/?'));
  assert.equal(new URLSearchParams(c.calls[0].path.split('?')[1]).get('q'), 'کیا & تویوتا');
  assert.equal(c.calls[0].options.signal, signal);
  assert.throws(() => c.cursor('https://example.com/api/v1/auth/referrals/rewards/history/?cursor=x', 'targets'));
  assert.throws(() => c.cursor('http://localhost:8000/api/v1/auth/referrals/rewards/targets/?cursor='+'a'.repeat(2049), 'targets'));
});
test('late response from the previous account is rejected', async () => {
  let resolve; const pending = new Promise(done => { resolve = done; }); const c = client(() => pending);
  const result = c.api.catalog(new AbortController().signal); c.changeSession(); resolve({ balance: 100 });
  await assert.rejects(result, /حساب کاربری تغییر/);
});
