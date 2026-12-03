import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function load(path, require) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, require, Error }); return exports;
}
class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }
function harness() {
  let version = 'first', saved; const calls = [];
  const api = { ApiError, getAuthSessionVersion: () => version, resolveMediaUrl: value => value || '', saveAuthTokens: value => { saved = value; version = 'rotated'; }, apiRequest: async (path, options) => { calls.push({ path, options }); return {}; } };
  const accounts = load('../src/lib/account-api.ts', () => api);
  return { api: load('../src/lib/phone-change-api.ts', name => name === '@/lib/api' ? api : accounts), calls, get saved() { return saved; }, switchAccount() { version = 'other'; } };
}
const result = () => ({ stage: 'complete', new_phone: '+989159876543', authentication: { access: 'new-access', refresh: 'new-refresh', user: { id: 1, username: '+989159876543', phone_number: '+989159876543', display_name: 'مالک', role: 'seller', profile_completed_at: '2026-01-01', business_access: null } } });

test('Iranian/Persian/Arabic phone and code digits normalize before requesting verification', () => {
  const { api } = harness();
  for (const input of ['۰۹۱۵۹۸۷۶۵۴۳', '٠٩١٥٩٨٧٦٥٤٣', '09159876543', '+98 915-987-6543', '00989159876543', '989159876543']) assert.equal(api.normalizeNewPhone(input), '+989159876543');
  for (const input of ['02191009100', '0915987654', 'phone', '091598765432']) assert.throws(() => api.normalizeNewPhone(input));
  assert.equal(api.latinDigits('۱۲٣۴۵٦'), '123456');
});

test('phone operations are authenticated, bounded, noncached and stage explicit', async () => {
  const env = harness(); const signal = new AbortController().signal;
  await env.api.startPhoneChange('۰۹۱۵۹۸۷۶۵۴۳', signal);
  await env.api.sendPhoneChangeCode('opaque-request', 'current', signal);
  await env.api.verifyPhoneChangeCode('opaque-request', 'new', '۱۲۳۴۵۶', signal);
  await env.api.readPhoneChange('opaque-request', signal);
  await env.api.cancelPhoneChange('opaque-request');
  for (const { options } of env.calls) { assert.equal(options.authenticated, true); assert.equal(options.cache, 'no-store'); assert.equal(options.timeoutMs, 30000); }
  assert.equal(JSON.parse(env.calls[0].options.body).phone_number, '+989159876543');
  assert.equal(JSON.parse(env.calls[1].options.body).stage, 'current');
  assert.equal(JSON.parse(env.calls[2].options.body).otp, '123456');
  assert.equal(JSON.parse(env.calls[2].options.body).stage, 'new');
  assert.equal(env.calls[3].options.signal, signal);
  assert.equal(env.calls[4].options.method, 'DELETE'); assert.equal(env.saved, undefined);
});

test('only a successful same-account confirmation replaces credentials and updates the mapped profile', () => {
  const env = harness(); const user = env.api.acceptPhoneChangeSession(result(), 'first', 1);
  assert.equal(user.id, 1); assert.equal(user.phoneNumber, '+989159876543');
  assert.equal(user.role, 'seller'); assert.equal(env.saved.refresh, 'new-refresh');
});

test('stale sessions, another identity and malformed confirmation cannot write any credentials', () => {
  for (const mode of ['session', 'identity', 'phone', 'partial', 'missing']) {
    const env = harness(), response = result();
    if (mode === 'session') env.switchAccount();
    if (mode === 'identity') response.authentication.user.id = 2;
    if (mode === 'phone') response.authentication.user.phone_number = '+989121111111';
    if (mode === 'partial') response.stage = 'new';
    if (mode === 'missing') delete response.authentication;
    assert.throws(() => env.api.acceptPhoneChangeSession(response, 'first', 1), error => [409, 502].includes(error.status));
    assert.equal(env.saved, undefined);
  }
});
