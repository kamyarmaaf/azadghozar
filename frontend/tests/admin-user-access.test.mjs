import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function harness() {
  const exports = {}, calls = []; let session = 1;
  let response = { user: { id: 12, role: 'buyer', is_active: true }, can_manage: true, reason: '', version: 'a'.repeat(64), roles: [{ value: 'buyer', label: 'خریدار' }] };
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/admin-users-api.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, URL, URLSearchParams, require: () => ({ getAuthSessionVersion: () => session, API_BASE_URL: 'https://local.invalid/api/v1', apiRequest: async (path, options) => { calls.push({ path, options }); return typeof response === 'function' ? response() : response; } }) });
  return { api: exports, calls, respond(value) { response = value; }, switchAccount() { session++; } };
}
test('access metadata is private, scoped to the selected user and cancellable', async () => {
  const env = harness(), signal = new AbortController().signal;
  await env.api.fetchAdminUserAccess(12, signal);
  assert.equal(env.calls[0].path, '/auth/admin/users/12/access/'); assert.equal(env.calls[0].options.signal, signal);
  assert.equal(env.calls[0].options.authenticated, true); assert.equal(env.calls[0].options.cache, 'no-store');
});
test('an account change discards an obsolete access response', async () => {
  const env = harness(); let release;
  env.respond(() => new Promise(resolve => { release = resolve; }));
  const pending = env.api.fetchAdminUserAccess(12, new AbortController().signal); env.switchAccount();
  release({ user: { id: 12 }, can_manage: true, roles: [], version: 'a'.repeat(64) });
  await assert.rejects(pending, /حساب کاربری تغییر/);
});
test('malformed or wrong-user metadata never enables management controls', async () => {
  const env = harness();
  for (const value of [null, { user: { id: 13 }, can_manage: true, roles: [], version: 'a'.repeat(64) }, { user: { id: 12 }, can_manage: true, roles: [], version: 'wrong' }]) {
    env.respond(value); await assert.rejects(env.api.fetchAdminUserAccess(12, new AbortController().signal), /اطلاعات مدیریت دسترسی/);
  }
});
test('mutations carry the reviewed version and reason to the separate access endpoint', async () => {
  const env = harness(), body = { role: 'expert', is_active: false, admin_note: 'توضیح مدیر', version: 'a'.repeat(64) };
  await env.api.changeAdminUserAccess(12, body);
  assert.equal(env.calls[0].options.method, 'PATCH'); assert.deepEqual(JSON.parse(env.calls[0].options.body), body);
  assert.equal(env.calls[0].path, '/auth/admin/users/12/access/');
});
