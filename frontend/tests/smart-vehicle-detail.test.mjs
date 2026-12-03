import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function harness(handler) {
  const calls = [], exports = {};
  let session = 'synthetic-session-a';
  const source = readFileSync(new URL('../src/lib/smart-vehicle-api.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, { exports, require: name => name === '@/lib/api' ? {
    getAuthSessionVersion: () => session,
    apiRequest: async (path, options) => { calls.push({ path, ...options }); return handler(path, options, calls.length); },
  } : {} });
  return { api: exports.vehicleApi, calls, switchAccount() { session = 'synthetic-session-b'; } };
}
const id = '12535260-e3cf-477e-8a6a-793739b7900d';

test('private detail reads are authenticated, uncached and cancellable', async () => {
  const env = harness(() => ({ id, version: 1 }));
  const signal = new AbortController().signal;
  await env.api.get(id, signal);
  assert.equal(env.calls[0].path, `/smart-vehicles/vehicles/${id}/`);
  assert.equal(env.calls[0].authenticated, true); assert.equal(env.calls[0].cache, 'no-store');
  assert.equal(env.calls[0].signal, signal);
});

test('reopening always requests the latest detail instead of returning a prior version', async () => {
  const env = harness((_path, _options, count) => ({ id, version: count }));
  assert.equal((await env.api.get(id)).version, 1);
  assert.equal((await env.api.get(id)).version, 2);
  assert.equal(env.calls.length, 2);
});

test('an old account response cannot populate a reopened private form', async () => {
  let resolve;
  const env = harness(() => new Promise(done => { resolve = done; }));
  const pending = env.api.get(id);
  env.switchAccount(); resolve({ id, version: 1 });
  await assert.rejects(pending, /حساب کاربری تغییر کرده است/);
});

test('deleted or inaccessible records never fall back to their previous detail response', async () => {
  const missing = new Error('Private record not found');
  const env = harness((_path, _options, count) => { if (count > 1) throw missing; return { id, version: 1 }; });
  await env.api.get(id);
  await assert.rejects(env.api.get(id), error => error === missing);
});

test('a failed detail read can be retried and does not keep a failed request cached', async () => {
  const env = harness((_path, _options, count) => { if (count === 1) throw new Error('offline'); return { id, version: 2 }; });
  await assert.rejects(env.api.get(id), /offline/);
  assert.equal((await env.api.get(id)).version, 2);
});
