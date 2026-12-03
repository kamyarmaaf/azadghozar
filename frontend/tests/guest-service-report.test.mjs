import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const requestId = '12535260-e3cf-477e-8a6a-793739b7900d';
const file = { id: 'a2588130-13ae-4adb-b2c7-0209a628378a', original_name: 'report.pdf', content_type: 'application/pdf', size: 12, created_at: '' };
class ApiError extends Error { constructor(message, status, payload) { super(message); this.status = status; this.payload = payload; } }
function harness({ response, grant, clickThrows = false } = {}) {
  const calls = [], fetches = [], urls = [], revoked = [], links = [], timers = [], bounds = [];
  const exports = {};
  const source = readFileSync(new URL('../src/lib/guest-service-report-api.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, {
    exports, DOMException,
    fetch: async (url, options) => { fetches.push({ url, ...options }); return typeof response === 'function' ? response() : response || { ok: true, blob: async () => new Blob(['synthetic private data']) }; },
    setTimeout: callback => { timers.push(callback); return timers.length; },
    URL: { createObjectURL(blob) { urls.push(blob); return 'blob:synthetic-report'; }, revokeObjectURL(url) { revoked.push(url); } },
    document: { createElement(tag) {
      assert.equal(tag, 'a');
      const link = { click() { if (clickThrows) throw new Error('Download blocked'); this.clicked = true; }, remove() { this.removed = true; } };
      links.push(link); return link;
    } },
    localStorage: { setItem() { throw new Error('A guest report token must never be persisted'); } },
    require(name) {
      if (name === '@/lib/api') return { API_BASE_URL: 'http://localhost:8000/api/v1', ApiError,
        apiRequest: async (path, options) => { calls.push({ path, ...options }); return grant || { report_token: 'synthetic-report-capability', expires_in: 600, report: { id: requestId } }; } };
      if (name === '@/lib/request-timeout') return { withRequestTimeout: (run, timeout, signal) => { bounds.push(timeout); return run(signal || new AbortController().signal); } };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return { api: exports, calls, fetches, urls, revoked, links, timers, bounds };
}

test('OTP identity and code stay in POST bodies, with cancellation and no account authentication', async () => {
  const env = harness();
  const signal = new AbortController().signal;
  await env.api.requestGuestReportOtp(requestId, '09121112233', signal);
  await env.api.verifyGuestReportOtp(requestId, '09121112233', '123456', signal);
  for (const call of env.calls) {
    assert.equal(call.method, 'POST'); assert.equal(call.cache, 'no-store');
    assert.equal(call.signal, signal); assert.notEqual(call.authenticated, true);
    assert.equal(call.path.includes('09121112233'), false);
    assert.equal(JSON.parse(call.body).request_id, requestId);
  }
  assert.equal(JSON.parse(env.calls[1].body).otp, '123456');
});

test('verification returns a temporary capability without touching login session storage', async () => {
  const env = harness(), start = Date.now();
  const result = await env.api.verifyGuestReportOtp(requestId, '09121112233', '123456');
  assert.equal(result.token, 'synthetic-report-capability');
  assert.equal(result.report.id, requestId);
  assert(result.expiresAt >= start + 600000 && result.expiresAt <= Date.now() + 600000);
});

test('a malformed or mismatched report grant cannot be shown', async () => {
  for (const grant of [
    { report_token: 'synthetic', expires_in: 600, report: { id: 'other-request' } },
    { report_token: '', expires_in: 600, report: { id: requestId } },
    { report_token: 'synthetic', expires_in: NaN, report: { id: requestId } },
    { report_token: 'synthetic', expires_in: -1, report: { id: requestId } },
  ]) {
    await assert.rejects(harness({ grant }).api.verifyGuestReportOtp(requestId, '09121112233', '123456'), /پاسخ دسترسی گزارش معتبر نیست/);
  }
});

test('private attachment uses only the scoped header, no cookies, referrer, public URL or login JWT', async () => {
  const env = harness();
  const signal = new AbortController().signal;
  await env.api.downloadGuestReport(requestId, 'synthetic-report-capability', file, signal);
  const request = env.fetches[0];
  assert(request.url.endsWith(`/guest-report/${requestId}/attachments/${file.id}/`));
  assert.equal(request.url.includes('synthetic-report-capability'), false);
  assert.equal(request.headers.Authorization, 'ServiceReport synthetic-report-capability');
  assert.equal(request.credentials, 'omit'); assert.equal(request.referrerPolicy, 'no-referrer'); assert.equal(request.cache, 'no-store');
  assert.equal(request.signal, signal); assert.deepEqual(env.bounds, [30000]);
  assert.equal(env.links[0].download, file.original_name); assert.equal(env.links[0].clicked, true); assert.equal(env.links[0].removed, true);
  env.timers[0](); assert.deepEqual(env.revoked, ['blob:synthetic-report']);
});

test('the final text report uses the secured download endpoint', async () => {
  const env = harness();
  await env.api.downloadGuestReport(requestId, 'synthetic');
  assert(env.fetches[0].url.endsWith(`/guest-report/${requestId}/download/`));
  assert.equal(env.links[0].download, `service-report-${requestId}.txt`);
});

test('expired capabilities and missing reports never create a downloadable blob', async () => {
  for (const status of [401, 403, 404]) {
    const env = harness({ response: { ok: false, status, json: async () => ({ detail: 'Access expired' }) } });
    await assert.rejects(env.api.downloadGuestReport(requestId, 'expired', file), error => error instanceof ApiError && error.status === status);
    assert.equal(env.urls.length, 0); assert.equal(env.links.length, 0);
  }
});

test('changing the tracked request while a body is downloading cannot save the old private file', async () => {
  let resolveBody, started;
  const bodyStarted = new Promise(resolve => { started = resolve; });
  const body = new Promise(resolve => { resolveBody = resolve; });
  const env = harness({ response: { ok: true, blob() { started(); return body; } } });
  const controller = new AbortController();
  const pending = env.api.downloadGuestReport(requestId, 'synthetic', file, controller.signal);
  await bodyStarted; controller.abort(); resolveBody(new Blob(['old synthetic private report']));
  await assert.rejects(pending, error => error.name === 'AbortError');
  assert.equal(env.urls.length, 0); assert.equal(env.links.length, 0);
});

test('download failure and unsafe filenames do not leak object URLs or path separators', async () => {
  const failed = harness({ clickThrows: true });
  await assert.rejects(failed.api.downloadGuestReport(requestId, 'synthetic', file), /Download blocked/);
  assert.deepEqual(failed.revoked, ['blob:synthetic-report']); assert.equal(failed.links[0].removed, true);
  const clean = harness();
  await clean.api.downloadGuestReport(requestId, 'synthetic', { ...file, original_name: '../unsafe\\name\r\n.pdf' });
  assert.equal(/[\\/\r\n]/.test(clean.links[0].download), false);
});
