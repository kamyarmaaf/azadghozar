import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(path, context = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, URL, require: () => ({}), ...context });
  return exports;
}

test('same-origin Django API URLs also resolve media and secure message sockets', () => {
  const process = { env: { NEXT_PUBLIC_API_BASE_URL: '/api/v1' } };
  const window = { location: { origin: 'https://azadgozar.test' } };
  const api = load('../src/lib/api.ts', { process, window });
  assert.equal(api.API_BASE_URL, 'https://azadgozar.test/api/v1');
  assert.equal(api.resolveMediaUrl('/media/listings/car.webp'), 'https://azadgozar.test/media/listings/car.webp');
  const messages = load('../src/lib/listing-messages-api.ts', { process, require: () => api });
  assert.equal(messages.listingMessagesSocketUrl(), 'wss://azadgozar.test/ws/catalog/messages/');
});

test('separate development API and configured WebSocket origins remain supported', () => {
  const process = { env: { NEXT_PUBLIC_API_BASE_URL: 'http://localhost:8000/api/v1/', NEXT_PUBLIC_WS_BASE_URL: 'https://messages.example.test' } };
  const api = load('../src/lib/api.ts', { process, window: { location: { origin: 'http://localhost:3000' } } });
  assert.equal(api.API_BASE_URL, 'http://localhost:8000/api/v1');
  const messages = load('../src/lib/listing-messages-api.ts', { process, require: () => api });
  assert.equal(messages.listingMessagesSocketUrl(), 'wss://messages.example.test/ws/catalog/messages/');
});

function authHarness(fetch) {
  const values = new Map();
  const localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  return load('../src/lib/api.ts', {
    process: { env: {} }, window: { location: { origin: 'http://localhost:3000' }, localStorage },
    fetch, Headers, FormData,
    require: () => ({ withRequestTimeout: (callback) => callback(undefined) }),
  });
}
function pendingResponse() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test('a delayed unauthorized notice request does not retry as the next account', async () => {
  const pending = pendingResponse();
  let calls = 0;
  const api = authHarness(() => { calls++; return pending.promise; });
  api.saveAuthTokens({ access: 'first-access', refresh: 'first-refresh' });
  const request = api.apiRequest('/operations/notifications/read-all/', { authenticated: true, method: 'PATCH' });
  api.saveAuthTokens({ access: 'second-access', refresh: 'second-refresh' });
  pending.resolve(new Response(JSON.stringify({ detail: 'Expired' }), { status: 401 }));
  await assert.rejects(request, (error) => error.status === 409);
  assert.equal(calls, 1);
  assert.equal(api.getAccessToken(), 'second-access');
});

test('a delayed successful private response cannot be delivered to the next account', async () => {
  const pending = pendingResponse();
  const api = authHarness(() => pending.promise);
  api.saveAuthTokens({ access: 'first-access', refresh: 'first-refresh' });
  const request = api.apiRequest('/operations/cases/', { authenticated: true });
  api.saveAuthTokens({ access: 'second-access', refresh: 'second-refresh' });
  pending.resolve(new Response(JSON.stringify({ results: [{ description: 'first account private data' }] })));
  await assert.rejects(request, error => error.status === 409);
  assert.equal(api.getRefreshToken(), 'second-refresh');
});

test('a delayed token refresh cannot overwrite tokens belonging to the next account', async () => {
  const pending = pendingResponse();
  const api = authHarness(() => pending.promise);
  api.saveAuthTokens({ access: 'first-access', refresh: 'first-refresh' });
  const refreshing = api.getRealtimeAccessToken(true);
  api.saveAuthTokens({ access: 'second-access', refresh: 'second-refresh' });
  pending.resolve(new Response(JSON.stringify({ access: 'stale-first-access' }), { status: 200 }));
  assert.equal(await refreshing, null);
  assert.equal(api.getAccessToken(), 'second-access');
  assert.equal(api.getRefreshToken(), 'second-refresh');
});

test('an expired access token still refreshes and retries within the same account', async () => {
  let calls = 0;
  const api = authHarness(async (url, options) => {
    calls++;
    if (url.endsWith('/auth/token/refresh/')) return new Response(JSON.stringify({ access: 'fresh-access' }));
    if (options.headers.get('Authorization') === 'Bearer fresh-access') return new Response(JSON.stringify({ unread_count: 2 }));
    return new Response(JSON.stringify({ detail: 'Expired' }), { status: 401 });
  });
  api.saveAuthTokens({ access: 'old-access', refresh: 'same-refresh' });
  const response = await api.apiRequest('/operations/notifications/unread-count/', { authenticated: true });
  assert.equal(response.unread_count, 2);
  assert.equal(calls, 3);
});


test('a temporary refresh failure preserves tokens for retry', async () => {
  const api = authHarness(async (url) => {
    if (url.endsWith('/auth/token/refresh/')) return new Response('{}', { status: 503 });
    return new Response('{}', { status: 401 });
  });
  api.saveAuthTokens({ access: 'old-access', refresh: 'same-refresh' });
  await assert.rejects(api.apiRequest('/auth/me/', { authenticated: true }), error => error.status === 503);
  assert.equal(api.getRefreshToken(), 'same-refresh');
});
