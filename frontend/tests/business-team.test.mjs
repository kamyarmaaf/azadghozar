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
  vm.runInNewContext(code, { exports, console, Error, require: name => name === '@/lib/business-api' ? api : require(name) });
  return exports.createBusinessTeamStore();
}
function pending() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
const member = id => ({ id, user: id, user_name: 'Member ' + id, status: 'active' });
const page = (results, next = null) => ({ results, next });

test('members follow every cursor and overlapping rows are deduplicated', async () => {
  const cursors = [];
  const state = team({ fetchBusinessMembers: async cursor => {
    cursors.push(cursor);
    return cursor ? page([member(2), member(1)]) : page([member(3), member(2)], 'cursor=next');
  } });
  await state.getState().load(true); await state.getState().load();
  assert.deepEqual(Array.from(state.getState().members, row => row.id), [3,2,1]);
  assert.deepEqual(cursors, [null, 'cursor=next']);
  assert.equal(state.getState().next, null);
});
test('failed next page preserves rows and retries the same cursor', async () => {
  let failed = true;
  const state = team({ fetchBusinessMembers: async cursor => {
    if (!cursor) return page([member(3)], 'next');
    if (failed) throw new Error('Offline');
    return page([member(2)]);
  } });
  await state.getState().load(true); await state.getState().load();
  assert.equal(state.getState().members.length, 1);
  assert.equal(state.getState().loadError, 'Offline');
  failed = false; await state.getState().load();
  assert.equal(state.getState().members.length, 2);
  assert.equal(state.getState().loadError, '');
});
test('failed refresh without a next page remains retryable', async () => {
  let fail = false;
  const state = team({ fetchBusinessMembers: async () => { if (fail) throw new Error('Offline'); return page([member(1)]); } });
  await state.getState().load(true); fail = true; await state.getState().load(true);
  fail = false; await state.getState().load();
  assert.equal(state.getState().loadError, '');
});
test('double delete sends one request and a failed delete retains the member', async () => {
  const response = pending(); let calls = 0;
  const state = team({ removeBusinessMember: () => { calls++; return response.promise; } });
  state.setState({ members: [member(1)] });
  const first = state.getState().remove(1);
  assert.equal(await state.getState().remove(1), false);
  response.resolve(); assert.equal(await first, true);
  assert.equal(calls, 1); assert.equal(state.getState().members.length, 0);
  const failing = team({ removeBusinessMember: async () => { throw new Error('Denied'); } });
  failing.setState({ members: [member(2)] });
  assert.equal(await failing.getState().remove(2), false);
  assert.equal(failing.getState().members.length, 1);
  assert.equal(failing.getState().mutationError, 'Denied');
});
test('add and update show only values returned by the API', async () => {
  const response = pending(); let adds = 0;
  const state = team({ addBusinessMember: () => { adds++; return response.promise; },
    updateBusinessMember: async id => ({ ...member(id), status: 'disabled' }) });
  const first = state.getState().add({ phoneNumber: '0912' });
  assert.equal(await state.getState().add({ phoneNumber: '0912' }), null);
  response.resolve(member(8)); await first;
  assert.equal(adds, 1); assert.equal(state.getState().members[0].id, 8);
  await state.getState().update(8, {});
  assert.equal(state.getState().members[0].status, 'disabled');
});
test('late responses in an old business store cannot affect the next account', async () => {
  const response = pending();
  const old = team({ fetchBusinessMembers: () => response.promise });
  const next = team({ fetchBusinessMembers: async () => page([member(99)]) });
  const loading = old.getState().load(true); await next.getState().load(true);
  response.resolve(page([member(1)])); await loading;
  assert.deepEqual(Array.from(next.getState().members, row => row.id), [99]);
});
