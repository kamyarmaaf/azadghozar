import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const notice = (id, is_read = false) => ({ id, title: 'Notice ' + id, is_read, created_at: '2026-10-17T00:00:00Z' });
const page = (results, next = null) => ({ results, next, count: results.length });
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
function store(operations) {
  const exports = {};
  const source = readFileSync(new URL('../src/stores/notifications.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  vm.runInNewContext(code, { exports, console,
    require: (name) => name === '@/lib/operations-api' ? { operations } : require(name),
  });
  return exports.useNotifications;
}

test('late notification list and count cannot leak into a new account', async () => {
  const list = deferred();
  const count = deferred();
  const state = store((path) => path.includes('unread-count') ? count.promise : list.promise);
  const loading = state.getState().load();
  const counting = state.getState().refreshCount();
  state.getState().reset();
  list.resolve(page([notice(55)]));
  count.resolve({ unread_count: 12 });
  await Promise.all([loading, counting]);
  assert.equal(state.getState().items.length, 0);
  assert.equal(state.getState().unreadCount, null);
  assert.equal(state.getState().loading, false);
});

test('notification pagination merges overlapping pages without duplicates', async () => {
  const state = store(async (path) => path.endsWith('page=1')
    ? page([notice(3), notice(2)], 'page=2') : page([notice(2), notice(1)]));
  await state.getState().load();
  await state.getState().load(false);
  assert.deepEqual(Array.from(state.getState().items, (item) => item.id), [3, 2, 1]);
  assert.equal(state.getState().nextPage, null);
});

test('one click marks the shared notice once and refreshes the real counter', async () => {
  const response = deferred();
  let writes = 0;
  const state = store((path, options) => {
    if (options?.method === 'PATCH') { writes++; return response.promise; }
    return Promise.resolve({ unread_count: 0 });
  });
  state.setState({ items: [notice(4)], unreadCount: 1 });
  const first = state.getState().mark(4);
  await state.getState().mark(4);
  assert.equal(writes, 1);
  response.resolve({});
  await first;
  assert.equal(state.getState().items[0].is_read, true);
  assert.equal(state.getState().unreadCount, 0);
});

test('late mark response cannot change the next account or its counter', async () => {
  const response = deferred();
  const state = store(() => response.promise);
  state.setState({ items: [notice(4)], unreadCount: 1 });
  const marking = state.getState().mark(4);
  state.getState().reset();
  state.setState({ items: [notice(9)], unreadCount: 7 });
  response.resolve({});
  await marking;
  assert.equal(state.getState().items[0].id, 9);
  assert.equal(state.getState().unreadCount, 7);
  assert.equal(state.getState().mutatingIds.length, 0);
});

test('read all includes a cutoff so newer notices remain unread', async () => {
  let cutoff;
  const state = store(async (path, options) => {
    if (options?.method === 'PATCH') {
      cutoff = JSON.parse(options.body).up_to_id;
      state.setState({ items: [notice(12), ...state.getState().items] });
      return {};
    }
    return { unread_count: 1 };
  });
  state.setState({ items: [notice(8), notice(5)], unreadCount: 2 });
  await state.getState().markAll();
  assert.equal(cutoff, 8);
  assert.equal(state.getState().items[0].is_read, false);
  assert.equal(state.getState().items[1].is_read, true);
  assert.equal(state.getState().unreadCount, 1);
});
