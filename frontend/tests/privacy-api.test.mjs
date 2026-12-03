import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function harness() {
  let version = 'first', token = 'access', status = 200, held;
  const calls = [], downloads = [], urls = [], controller = new AbortController();
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/privacy-api.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const api = { API_BASE_URL: 'https://api.example.test/api/v1', getAuthSessionVersion: () => version, getRealtimeAccessToken: async () => token, apiRequest: async (path, options) => { calls.push({ path, options }); return {}; } };
  vm.runInNewContext(code, { exports, URLSearchParams, require: name => name === '@/lib/api' ? api : { withRequestTimeout: (operation, timeout, signal) => { assert.equal(timeout, 90000); return operation(signal); } }, URL: { createObjectURL: blob => { urls.push(blob); return 'blob:private'; }, revokeObjectURL: () => {} }, document: { createElement: () => { const link = { click: () => downloads.push(link) }; return link; } }, setTimeout: fn => fn(), fetch: async (url, options) => { calls.push({ url, options }); if (held) await held; return { ok: status === 200, status, headers: { get: () => 'application/json' }, json: async () => ({ detail: 'expired' }), blob: async () => ({ data: 'personal' }) }; }, Error });
  return { api: exports, calls, downloads, urls, controller, switchAccount() { version = 'other'; }, status(value) { status = value; }, hold() { let resolve; held = new Promise(done => { resolve = done; }); return resolve; } };
}

test('privacy request APIs use fixed authenticated routes and bounded pages without following arbitrary URLs', async () => {
  const env = harness(), signal = env.controller.signal;
  await env.api.privacyApi.list(2, signal);
  await env.api.privacyApi.start('deletion', 'reason', 'key', signal);
  await env.api.privacyApi.send('id', signal); await env.api.privacyApi.verify('id', '123456', signal);
  await env.api.privacyApi.read('id', signal); await env.api.privacyApi.cancel('id', signal);
  await env.api.privacyApi.adminList(3, 'نام', 'pending', signal);
  await env.api.privacyApi.review({ id: 'id', updated_at: 'version' }, 'rejected', 'reply', signal);
  for (const call of env.calls) { assert.equal(call.options.authenticated, true); assert.equal(call.options.cache, 'no-store'); assert.equal(call.options.signal, signal); assert.equal(call.options.timeoutMs, 30000); }
  assert(env.calls[0].path.endsWith('?page=2'));
  assert.equal(JSON.parse(env.calls[1].options.body).confirmed, true);
  assert.equal(env.calls[5].options.method, 'DELETE');
  assert.equal(JSON.parse(env.calls[7].options.body).expected_updated_at, 'version');
});

test('personal export downloads only to an attachment after an authenticated noncached request', async () => {
  const env = harness(); await env.api.downloadPersonalData('request-id', env.controller.signal);
  assert.equal(env.calls[0].url, 'https://api.example.test/api/v1/auth/privacy/requests/request-id/download/');
  assert.equal(env.calls[0].options.headers.Authorization, 'Bearer access'); assert.equal(env.calls[0].options.cache, 'no-store');
  assert.equal(env.downloads[0].download, 'azadgozar-personal-request-id.json'); assert.equal(env.urls.length, 1);
});

test('expired exports, cancellation and delayed previous-account responses never create a download', async () => {
  const expired = harness(); expired.status(409); await assert.rejects(expired.api.downloadPersonalData('id', expired.controller.signal), /expired/); assert.equal(expired.downloads.length, 0);
  for (const mode of ['account', 'abort']) {
    const env = harness(), release = env.hold(), request = env.api.downloadPersonalData('id', env.controller.signal);
    await new Promise(done => setTimeout(done, 0));
    if (mode === 'account') env.switchAccount(); else env.controller.abort();
    release(); await assert.rejects(request); assert.equal(env.downloads.length, 0); assert.equal(env.urls.length, 0);
  }
});
