import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require = createRequire(import.meta.url);
function team(api) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL('../src/stores/business-team.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, console, Error, AbortController, require: name => name === '@/lib/business-api' ? api : require(name) });
  return exports.createBusinessTeamStore();
}
function pending() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
const member = id => ({ id, user: id, user_name: 'Member '+id, status: 'active' });
const page = (results, next = null, previous = null) => ({ results, next, previous });
const ids = state => Array.from(state.getState().members, row => row.id);

test('next and previous replace rows and retain the search', async () => {
  const calls = [];
  const state = team({ fetchBusinessMembers: async input => {
    calls.push({ cursor: input.cursor, query: input.query });
    return input.cursor ? page([member(1)], null, 'back') : page([member(3), member(2)], 'next');
  } });
  await state.getState().load({ query: 'Ali', cursor: null });
  await state.getState().load({ cursor: 'next' });
  assert.deepEqual(ids(state), [1]); assert.equal(state.getState().previous, 'back');
  await state.getState().load({ cursor: null });
  assert.deepEqual(ids(state), [3, 2]);
  assert.deepEqual(calls, [{ cursor: null, query: 'Ali' }, { cursor: 'next', query: 'Ali' }, { cursor: null, query: 'Ali' }]);
});

test('failed page retries exactly the requested cursor without old rows', async () => {
  let fail = true;
  const state = team({ fetchBusinessMembers: async input => {
    if (!input.cursor) return page([member(3)], 'next');
    if (fail) throw new Error('Offline');
    return page([member(2)], null, 'back');
  } });
  await state.getState().load(); await state.getState().load({ cursor: 'next' });
  assert.equal(state.getState().loadError, 'Offline'); assert.deepEqual(ids(state), []);
  fail = false; await state.getState().load();
  assert.deepEqual(ids(state), [2]); assert.equal(state.getState().cursor, 'next');
});

test('rapid searches abort old request and late response cannot win', async () => {
  const old = pending(); let oldSignal;
  const state = team({ fetchBusinessMembers: input => {
    if (input.query === 'old') { oldSignal = input.signal; return old.promise; }
    return Promise.resolve(page([member(99)]));
  } });
  const first = state.getState().load({ query: 'old', cursor: null });
  await state.getState().load({ query: 'new', cursor: null });
  assert.equal(oldSignal.aborted, true);
  old.resolve(page([member(1)])); await first;
  assert.deepEqual(ids(state), [99]); assert.equal(state.getState().query, 'new');
});

test('leaving cancels reads and Strict Mode remount can load again', async () => {
  const old = pending(); let signal;
  const state = team({ fetchBusinessMembers: input => { signal = input.signal; return old.promise; } });
  const loading = state.getState().load(); state.getState().cancel();
  assert.equal(signal.aborted, true); old.resolve(page([member(1)])); await loading;
  assert.deepEqual(ids(state), []); assert.equal(state.getState().loading, false);
  await state.getState().load(); assert.deepEqual(ids(state), [1]);
});

test('double delete sends once and reloads a bounded page; failed deletion retains rows', async () => {
  const response = pending(); let calls = 0;
  const state = team({ removeBusinessMember: () => { calls++; return response.promise; }, fetchBusinessMembers: async () => page([member(2)]) });
  state.setState({ members: [member(1)] });
  const first = state.getState().remove(1);
  assert.equal(await state.getState().remove(1), false);
  response.resolve(); assert.equal(await first, true); assert.equal(calls, 1);
  assert.deepEqual(ids(state), [2]);
  const failing = team({ removeBusinessMember: async () => { throw new Error('Denied'); } });
  failing.setState({ members: [member(2)] });
  assert.equal(await failing.getState().remove(2), false); assert.deepEqual(ids(failing), [2]);
  assert.equal(failing.getState().mutationError, 'Denied');
});

test('adding into a full page reloads instead of growing the list', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => member(i+1));
  let adds = 0;
  const state = team({ addBusinessMember: async () => { adds++; return member(99); }, fetchBusinessMembers: async () => page([member(99), ...rows.slice(0,19)], 'next') });
  state.setState({ members: rows });
  assert.equal((await state.getState().add({ phoneNumber: '0912' })).id, 99);
  assert.equal(adds, 1); assert.equal(state.getState().members.length, 20);
  assert.equal(state.getState().members[0].id, 99);
});

test('after deleting the last row of a later page fall back to page one', async () => {
  const calls = [];
  const state = team({ removeBusinessMember: async () => {}, fetchBusinessMembers: async input => { calls.push(input.cursor); return input.cursor ? page([]) : page([member(5)]); } });
  state.setState({ members: [member(1)], cursor: 'last', query: 'user' });
  assert.equal(await state.getState().remove(1), true);
  assert.deepEqual(calls, ['last', null]); assert.deepEqual(ids(state), [5]);
});

test('a mutation finishing after leaving does not start another fetch', async () => {
  const write = pending(); let reads = 0;
  const state = team({ updateBusinessMember: () => write.promise, fetchBusinessMembers: async () => { reads++; return page([]); } });
  const saving = state.getState().update(1, {});
  state.getState().cancel(); write.resolve(member(1)); await saving;
  assert.equal(reads, 0);
});

function apiClient(request) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/business-api.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, URL, URLSearchParams, Error,
    require: name => name === '@/lib/api' ? { API_BASE_URL: 'http://localhost:8000/api/v1', apiRequest: request, resolveMediaUrl: x => x } : require(name) });
  return exports;
}

test('member pagination only copies the cursor into the known authenticated endpoint', async () => {
  const calls = [];
  const api = apiClient(async (path, options) => {
    calls.push({ path, options });
    return page([], 'https://other.example/api/v1/businesses/me/members/?cursor=opaque-next', 'http://localhost:8000/api/v1/businesses/me/members/?cursor=back');
  });
  const controller = new AbortController();
  const result = await api.fetchBusinessMembers({ cursor: 'older', query: 'عضو خاص', signal: controller.signal });
  assert.ok(calls[0].path.startsWith('/businesses/me/members/?'));
  const query = new URL(calls[0].path, 'http://localhost').searchParams;
  assert.equal(query.get('cursor'), 'older'); assert.equal(query.get('q'), 'عضو خاص'); assert.equal(query.get('page_size'), '20');
  assert.equal(calls[0].options.signal, controller.signal); assert.equal(calls[0].options.authenticated, true);
  assert.equal(result.next, 'opaque-next'); assert.equal(result.previous, 'back');
});

test('member cursors cannot point at a different API path or contain oversized tokens', () => {
  const api = apiClient(() => {});
  assert.equal(api.businessMemberCursor(null), null);
  assert.throws(() => api.businessMemberCursor('http://localhost:8000/api/v1/auth/me/?cursor=bad'));
  assert.throws(() => api.businessMemberCursor('http://localhost:8000/api/v1/businesses/me/members/?cursor='+'a'.repeat(2049)));
});
