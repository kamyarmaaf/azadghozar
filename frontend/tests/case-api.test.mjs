import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function harness() {
  const exports = {}, calls = []; let session = 1, result = { results: [], count: 0, next: null, previous: null };
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/case-api.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, URLSearchParams, require: () => ({ getAuthSessionVersion: () => session, apiRequest: async (path, options) => { calls.push({ path, options }); return typeof result === 'function' ? result() : result; } }) });
  return { api: exports, calls, setResult(value) { result = value; }, changeAccount() { session++; } };
}
const query = { q: '  تحویل خودرو  ', requester: 'علی محمدی', status: 'reviewing', page: 3 };
test('case filters and page are sent to the reviewer API with cancellation and no cache', async () => {
  const env = harness(), signal = new AbortController().signal;
  await env.api.getCaseList(true, query, signal);
  const { path, options } = env.calls[0], url = new URL(path, 'https://synthetic.invalid');
  assert.equal(url.pathname, '/operations/organization/'); assert.equal(url.searchParams.get('page'), '3');
  assert.equal(url.searchParams.get('q'), 'تحویل خودرو'); assert.equal(url.searchParams.get('requester'), 'علی محمدی'); assert.equal(url.searchParams.get('status'), 'reviewing');
  assert.equal(options.signal, signal); assert.equal(options.authenticated, true); assert.equal(options.cache, 'no-store'); assert.equal(env.calls.length, 1);
});
test('personal searches never send an applicant filter or fetch additional pages', async () => {
  const env = harness(); await env.api.getCaseList(false, query, new AbortController().signal);
  const url = new URL(env.calls[0].path, 'https://synthetic.invalid');
  assert.equal(url.pathname, '/operations/cases/'); assert.equal(url.searchParams.has('requester'), false); assert.equal(env.calls.length, 1);
});
test('clearing filters produces a clean page-one URL', () => {
  const { api } = harness(); assert.equal(api.caseListPath(true, api.emptyCaseQuery), '/operations/organization/?page=1');
});
test('malformed and oversized lists raise errors instead of an empty-list success', async () => {
  const env = harness();
  for (const payload of [{ detail: 'upstream failed' }, { results: [], count: -1, next: null }, { results: Array(21).fill({}), count: 21, next: null }]) {
    env.setResult(payload); await assert.rejects(env.api.getCaseList(true, query, new AbortController().signal), /پاسخ فهرست/);
  }
});
test('a late case response cannot populate a different account', async () => {
  const env = harness(); let resolve; env.setResult(() => new Promise(done => { resolve = done; }));
  const pending = env.api.getCaseList(true, query, new AbortController().signal); env.changeAccount(); resolve({ results: [], count: 0, next: null });
  await assert.rejects(pending, /حساب کاربری تغییر کرده/);
});
