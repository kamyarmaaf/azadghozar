import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as comparisonHelpers from '../src/lib/comparison-selection.mjs';

const require = createRequire(import.meta.url);
function loadStore(file, dependencies = {}, globals = {}) {
  const exports = {};
  const source = readFileSync(new URL('../src/stores/' + file, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } });
  vm.runInNewContext(outputText, {
    exports, console, ...globals,
    require: (name) => dependencies[name] || require(name),
  });
  return exports;
}
function storage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
}
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
function favorites(api) {
  return loadStore('favorites.ts', { '@/lib/listing-api': api }).useFavorites;
}

test('comparison persists in the tab session and ignores legacy local selections', () => {
  const sessionStorage = storage();
  const localStorage = storage();
  localStorage.setItem('azadgozar-comparison', JSON.stringify({ state: { selectedIds: [99] }, version: 0 }));
  const load = () => loadStore('comparison.ts', { '@/lib/comparison-selection.mjs': comparisonHelpers }, { sessionStorage, localStorage }).useComparison;
  const first = load();
  assert.equal(first.getState().selectedIds.length, 0);
  first.getState().toggle(12);
  first.getState().toggle(34);
  assert.deepEqual(Array.from(load().getState().selectedIds), [12, 34]);
  assert.equal(JSON.parse(localStorage.getItem('azadgozar-comparison')).state.selectedIds[0], 99);
  sessionStorage.removeItem('azadgozar-comparison-session');
  assert.equal(load().getState().selectedIds.length, 0);
});


test('favorite membership checks only visible IDs and retains negative results', async () => {
  const requests = [];
  const store = favorites({ fetchFavoriteStatuses: async ids => { requests.push(ids); return [2]; } });
  await store.getState().checkFavorites([1, 2, 2], new AbortController().signal);
  assert.deepEqual(requests.map(ids => Array.from(ids)), [[1, 2]]);
  assert.deepEqual(Array.from(store.getState().knownIds), [1, 2]);
  assert.deepEqual(Array.from(store.getState().favoriteIds), [2]);
  assert.equal('listings' in store.getState(), false);
});
test('a late favorites response cannot restore the previous account after reset', async () => {
  const response = deferred();
  const store = favorites({ fetchFavoriteStatuses: () => response.promise });
  const loading = store.getState().checkFavorites([88], new AbortController().signal);
  store.getState().reset(); response.resolve([88]); await loading;
  assert.equal(store.getState().favoriteIds.length, 0);
  assert.equal(store.getState().knownIds.length, 0);
});
test('double clicks send one mutation and late mutation replies are ignored after logout', async () => {
  const response = deferred(); let calls = 0;
  const store = favorites({ addListingFavorite: () => { calls++; return response.promise; } });
  store.setState({ knownIds: [4] });
  const first = store.getState().toggleFavorite({ id: 4 });
  await store.getState().toggleFavorite({ id: 4 }); assert.equal(calls, 1);
  store.getState().reset(); response.resolve({ listing: { id: 4 } }); await first;
  assert.equal(store.getState().favoriteIds.length, 0);
  assert.equal(store.getState().mutatingIds.length, 0);
});
test('favorite membership cache stays bounded while visiting many pages', async () => {
  const store = favorites({ fetchFavoriteStatuses: async ids => ids });
  for (let start = 1; start < 1000; start += 20) {
    await store.getState().checkFavorites(Array.from({ length: 20 }, (_, index) => start + index), new AbortController().signal);
    assert(store.getState().knownIds.length <= 256); assert(store.getState().favoriteIds.length <= 256);
  }
  assert(store.getState().favoriteIds.includes(1000)); assert(!store.getState().knownIds.includes(1));
});
test('an aborted membership read cannot update the cache', async () => {
  const response = deferred(), controller = new AbortController();
  const store = favorites({ fetchFavoriteStatuses: () => response.promise });
  const reading = store.getState().checkFavorites([9], controller.signal);
  controller.abort(); response.resolve([9]); await reading;
  assert.equal(store.getState().knownIds.length, 0);
});
test('unknown or evicted hearts check the server before toggling an existing favorite', async () => {
  const calls = [];
  const store = favorites({ fetchFavoriteStatuses: async ids => { calls.push('status'); return ids; }, removeListingFavorite: async id => { calls.push(['remove', id]); } });
  assert.equal(await store.getState().toggleFavorite({ id: 10 }), false);
  assert.deepEqual(calls, ['status', ['remove', 10]]);
  assert(store.getState().knownIds.includes(10)); assert(!store.getState().favoriteIds.includes(10));
});
test('a stale membership response cannot undo a completed removal', async () => {
  const response = deferred();
  const store = favorites({ fetchFavoriteStatuses: () => response.promise, removeListingFavorite: async () => {} });
  store.getState().rememberFavorites([5]);
  const reading = store.getState().checkFavorites([5], new AbortController().signal);
  await store.getState().removeFavorite(5); response.resolve([5]); await reading;
  assert(!store.getState().favoriteIds.includes(5)); assert.equal(store.getState().revision, 1);
});
test('a failed favorite mutation releases the lock for a retry', async () => {
  let calls = 0;
  const store = favorites({ addListingFavorite: async () => { if (++calls === 1) throw new Error('offline'); return { listing: { id: 7 } }; } });
  store.setState({ knownIds: [7] });
  await assert.rejects(store.getState().toggleFavorite({ id: 7 }), /offline/);
  assert.equal(store.getState().mutatingIds.length, 0);
  assert.equal(await store.getState().toggleFavorite({ id: 7 }), true);
});
