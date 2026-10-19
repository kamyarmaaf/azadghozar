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

test('favorites follows every page and removes duplicates', async () => {
  const pages = [];
  const store = favorites({
    fetchListingFavorites: async (page) => {
      pages.push(page);
      return page === 1 ? { next: 'page=2', results: [{ listing: { id: 1 } }] }
        : { next: null, results: [{ listing: { id: 1 } }, { listing: { id: 2 } }] };
    },
  });
  await store.getState().loadFavorites();
  assert.deepEqual(pages, [1, 2]);
  assert.deepEqual(Array.from(store.getState().favoriteIds), [1, 2]);
});

test('a late favorites response cannot restore the previous account after reset', async () => {
  const response = deferred();
  const store = favorites({ fetchListingFavorites: () => response.promise });
  const loading = store.getState().loadFavorites();
  store.getState().reset();
  response.resolve({ next: null, results: [{ listing: { id: 88 } }] });
  await loading;
  assert.equal(store.getState().favoriteIds.length, 0);
  assert.equal(store.getState().hasLoaded, false);
});

test('double clicks send one mutation and late mutation replies are ignored after logout', async () => {
  const response = deferred();
  let calls = 0;
  const store = favorites({ addListingFavorite: () => { calls++; return response.promise; } });
  store.setState({ hasLoaded: true });
  const first = store.getState().toggleFavorite({ id: 4 });
  await store.getState().toggleFavorite({ id: 4 });
  assert.equal(calls, 1);
  store.getState().reset();
  response.resolve({ listing: { id: 4 } });
  await first;
  assert.equal(store.getState().favoriteIds.length, 0);
  assert.equal(store.getState().mutatingIds.length, 0);
});
