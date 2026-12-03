import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const FIRST = { access: 'first-access', refresh: 'first-refresh' };
const SECOND = { access: 'second-access', refresh: 'second-refresh' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function module(path, context) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, Error, TypeError, URL, Headers, FormData,
    AbortController, DOMException, setTimeout, clearTimeout, ...context });
  return exports;
}
function harness(handler) {
  const values = new Map(), listeners = [], calls = [];
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
  const timeout = module('../src/lib/request-timeout.ts', {});
  const api = module('../src/lib/api.ts', {
    process: { env: {} },
    window: { location: { origin: 'http://localhost:3002' }, localStorage,
      addEventListener: (name, callback) => { if (name === 'storage') listeners.push(callback); } },
    fetch: (url, options) => {
      const sent = { url, ...options, headers: new Headers(options.headers) };
      calls.push(sent);
      return handler(sent);
    },
    require: name => {
      assert.equal(name, '@/lib/request-timeout');
      return timeout;
    },
  });
  api.saveAuthTokens(FIRST);
  return { api, calls, externalTokens(tokens) {
    const oldValue = api.getRefreshToken();
    if (tokens) {
      localStorage.setItem('azadgozar-access-token', tokens.access);
      localStorage.setItem(api.REFRESH_TOKEN_KEY, tokens.refresh);
    } else {
      localStorage.removeItem('azadgozar-access-token');
      localStorage.removeItem(api.REFRESH_TOKEN_KEY);
    }
    listeners.forEach(callback => callback({ key: api.REFRESH_TOKEN_KEY, storageArea: localStorage,
      oldValue, newValue: tokens?.refresh ?? null }));
  } };
}
function retryHarness() {
  const started = deferred(), response = deferred();
  const result = harness(({ url, headers }) => {
    if (url.endsWith('/auth/token/refresh/')) return json({ access: 'first-fresh' });
    if (headers.get('Authorization') === 'Bearer first-access') return json({ detail: 'expired' }, 401);
    started.resolve();
    return response.promise;
  });
  return { ...result, started, response };
}
const stale = error => error.status === 409 && error.payload === null;

for (const method of ['GET', 'PATCH', 'POST']) {
  test(`a delayed authenticated ${method} retry cannot deliver the old account's data`, async () => {
    const { api, calls, started, response } = retryHarness();
    const request = api.apiRequest('/operations/cases/', { authenticated: true, method,
      ...(method === 'GET' ? {} : { body: JSON.stringify({ message: 'first-account action' }) }) });
    await started.promise;
    api.saveAuthTokens(SECOND);
    response.resolve(json({ private_data: 'FIRST ACCOUNT ONLY' }));
    await assert.rejects(request, stale);
    assert.equal(api.getAccessToken(), SECOND.access);
    assert.equal(api.getRefreshToken(), SECOND.refresh);
    assert.equal(calls.length, 3);
    assert.equal(calls[2].headers.get('Authorization'), 'Bearer first-fresh');
    assert(!calls.some(call => call.headers.get('Authorization') === 'Bearer second-access'));
  });
}

for (const status of [400, 401, 403, 503]) {
  test(`a stale retried ${status} response cannot expose its payload or reset the new account`, async () => {
    const { api, calls, started, response } = retryHarness();
    const request = api.apiRequest('/auth/me/', { authenticated: true });
    await started.promise;
    api.saveAuthTokens(SECOND);
    response.resolve(json({ detail: 'FIRST ACCOUNT PRIVATE ERROR' }, status));
    await assert.rejects(request, stale);
    assert.equal(api.getRefreshToken(), SECOND.refresh);
    assert.equal(calls.length, 3);
  });
}

test('the retry is guarded until its response body has finished decoding', async () => {
  const { api, started, response } = retryHarness();
  const bodyStarted = deferred(), body = deferred();
  const request = api.apiRequest('/operations/notifications/', { authenticated: true });
  await started.promise;
  response.resolve({ status: 200, ok: true, text: () => { bodyStarted.resolve(); return body.promise; } });
  await bodyStarted.promise;
  api.saveAuthTokens(SECOND);
  body.resolve(JSON.stringify({ private_data: 'FIRST ACCOUNT ONLY' }));
  await assert.rejects(request, stale);
});

test('logging out also discards an already sent authenticated retry', async () => {
  const { api, started, response } = retryHarness();
  const request = api.apiRequest('/auth/me/', { authenticated: true });
  await started.promise;
  api.clearAuthTokens();
  response.resolve(json({ id: 'first account' }));
  await assert.rejects(request, stale);
  assert.equal(api.getAccessToken(), null);
  assert.equal(api.getRefreshToken(), null);
});

test('switching accounts while refresh waits prevents the old mutation from being retried', async () => {
  const refreshStarted = deferred(), refreshing = deferred();
  const { api, calls } = harness(({ url }) => {
    if (url.endsWith('/auth/token/refresh/')) { refreshStarted.resolve(); return refreshing.promise; }
    return json({ detail: 'expired' }, 401);
  });
  const request = api.apiRequest('/operations/notifications/read-all/', { authenticated: true, method: 'PATCH' });
  await refreshStarted.promise;
  api.saveAuthTokens(SECOND);
  refreshing.resolve(json({ access: 'stale-first-access' }));
  await assert.rejects(request, stale);
  assert.equal(calls.length, 2);
  assert.equal(api.getAccessToken(), SECOND.access);
});

for (const status of [200, 401]) {
  test(`refresh ${status} from before logout cannot affect a new session using the same refresh token`, async () => {
    const refreshing = deferred();
    const { api } = harness(() => refreshing.promise);
    const request = api.getRealtimeAccessToken(true);
    api.clearAuthTokens();
    api.saveAuthTokens({ access: 'new-login-access', refresh: FIRST.refresh });
    refreshing.resolve(json(status === 200 ? { access: 'stale-first-access' } : { detail: 'expired' }, status));
    assert.equal(await request, null);
    assert.equal(api.getAccessToken(), 'new-login-access');
    assert.equal(api.getRefreshToken(), FIRST.refresh);
  });
}

test('refresh sharing is scoped to the session generation, not just the token text', async () => {
  const old = deferred(), current = deferred();
  let refreshes = 0;
  const { api } = harness(() => (++refreshes === 1 ? old.promise : current.promise));
  const previous = api.getRealtimeAccessToken(true);
  api.clearAuthTokens();
  api.saveAuthTokens({ access: 'new-login-access', refresh: FIRST.refresh });
  const next = api.getRealtimeAccessToken(true);
  old.resolve(json({ access: 'stale-first-access' }));
  current.resolve(json({ access: 'current-access' }));
  const results = await Promise.all([previous, next]);
  assert.deepEqual(results, [null, 'current-access']);
  assert.equal(refreshes, 2);
  assert.equal(api.getAccessToken(), 'current-access');
});

test('account changes in another tab invalidate a retry even when the token later returns to its old value', async () => {
  const { api, started, response, externalTokens } = retryHarness();
  const request = api.apiRequest('/auth/me/', { authenticated: true });
  await started.promise;
  externalTokens(SECOND);
  externalTokens({ access: 'new-login-access', refresh: FIRST.refresh });
  response.resolve(json({ private_data: 'old session' }));
  await assert.rejects(request, stale);
  assert.equal(api.getAccessToken(), 'new-login-access');
});

test('parallel requests still share one refresh and retry as the same account', async () => {
  const refreshing = deferred(), refreshStarted = deferred();
  let refreshes = 0;
  const { api, calls } = harness(({ url, headers }) => {
    if (url.endsWith('/auth/token/refresh/')) { refreshes++; refreshStarted.resolve(); return refreshing.promise; }
    return headers.get('Authorization') === 'Bearer first-fresh' ? json({ id: 1 }) : json({}, 401);
  });
  const requests = Array.from({ length: 3 }, () => api.apiRequest('/auth/me/', { authenticated: true }));
  await refreshStarted.promise;
  refreshing.resolve(json({ access: 'first-fresh' }));
  const results = await Promise.all(requests);
  assert.equal(refreshes, 1);
  assert.equal(calls.length, 7);
  assert(results.every(value => value.id === 1));
});

test('parallel rejected refresh callers all retain the legitimate 401 needed for logout', async () => {
  const refreshing = deferred(), started = deferred();
  let refreshes = 0;
  const { api } = harness(({ url }) => {
    if (url.endsWith('/auth/token/refresh/')) { refreshes++; started.resolve(); return refreshing.promise; }
    return json({}, 401);
  });
  const requests = Array.from({ length: 3 }, () => api.apiRequest('/auth/me/', { authenticated: true }));
  const results = Promise.allSettled(requests);
  await started.promise;
  refreshing.resolve(json({ detail: 'rejected refresh' }, 401));
  assert((await results).every(value => value.status === 'rejected' && value.reason.status === 401));
  assert.equal(refreshes, 1);
  assert.equal(api.getRefreshToken(), null);
});

test('settling an old refresh cannot clear or duplicate the next account pending refresh', async () => {
  const old = deferred(), current = deferred();
  let refreshes = 0;
  const { api } = harness(() => (++refreshes === 1 ? old.promise : current.promise));
  const previous = api.getRealtimeAccessToken(true);
  api.saveAuthTokens(SECOND);
  const next = api.getRealtimeAccessToken(true);
  old.resolve(json({ detail: 'old refresh rejected' }, 401));
  assert.equal(await previous, null);
  const sameNext = api.getRealtimeAccessToken(true);
  current.resolve(json({ access: 'second-fresh' }));
  assert.deepEqual(await Promise.all([next, sameNext]), ['second-fresh', 'second-fresh']);
  assert.equal(refreshes, 2);
  assert.equal(api.getAccessToken(), 'second-fresh');
  assert.equal(api.getRefreshToken(), SECOND.refresh);
});

for (const status of [400, 401, 403]) {
  test(`a genuine refresh ${status} still expires its own session with a 401 result`, async () => {
    const { api } = harness(({ url }) => url.endsWith('/auth/token/refresh/') ? json({ detail: 'rejected refresh' }, status) : json({}, 401));
    await assert.rejects(api.apiRequest('/auth/me/', { authenticated: true }), error => error.status === 401);
    assert.equal(api.getAccessToken(), null);
    assert.equal(api.getRefreshToken(), null);
  });
}

test('a retry that is still unauthorized does not start a refresh loop', async () => {
  const { api, calls } = harness(({ url }) => url.endsWith('/auth/token/refresh/') ? json({ access: 'first-fresh' }) : json({}, 401));
  await assert.rejects(api.apiRequest('/auth/me/', { authenticated: true }), error => error.status === 401);
  assert.equal(calls.length, 3);
});

test('caller cancellation while refresh waits prevents sending the retried mutation', async () => {
  const refreshStarted = deferred(), refreshing = deferred();
  let writes = 0;
  const { api } = harness(({ url, headers, signal }) => {
    if (url.endsWith('/auth/token/refresh/')) { refreshStarted.resolve(); return refreshing.promise; }
    if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    if (headers.get('Authorization') === 'Bearer first-fresh') { writes++; return json({ saved: true }); }
    return json({}, 401);
  });
  const controller = new AbortController();
  const request = api.apiRequest('/operations/cases/', { authenticated: true, method: 'POST', body: '{}', signal: controller.signal });
  await refreshStarted.promise;
  controller.abort();
  refreshing.resolve(json({ access: 'first-fresh' }));
  await assert.rejects(request, error => error.name === 'AbortError');
  assert.equal(writes, 0);
});

test('a normal public request remains independent of account changes', async () => {
  const pending = deferred();
  const { api } = harness(() => pending.promise);
  const request = api.apiRequest('/operations/public/');
  api.saveAuthTokens(SECOND);
  pending.resolve(json({ site: 'public' }));
  assert.equal((await request).site, 'public');
});
