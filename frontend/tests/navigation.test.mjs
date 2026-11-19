import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function moduleCode(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

function harness(start) {
  const listeners = new Map();
  const entries = [{ url: new URL(start, 'https://azadgozar.test'), state: { nextInternal: true } }];
  let index = 0;
  const emit = (event) => { for (const fn of listeners.get(event) || []) fn(); };
  const browser = {
    get location() { return entries[index].url; },
    scrollTo() {},
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    history: {
      get state() { return entries[index].state; },
      pushState(state, _, url) { entries.splice(index + 1); entries.push({ url: new URL(url, browser.location), state }); index++; },
      replaceState(state, _, url) { entries[index] = { url: new URL(url, browser.location), state }; },
      back() { if (index > 0) { index--; emit('popstate'); } },
      forward() { if (index + 1 < entries.length) { index++; emit('popstate'); } },
    },
  };
  const routes = { exports: {} };
  vm.runInNewContext(moduleCode('../src/lib/routes.ts'), { exports: routes.exports, URLSearchParams });
  const exports = {};
  const create = (init) => {
    let state;
    const getState = () => state;
    const setState = (patch) => { state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }; };
    state = init(setState, getState);
    return { getState, setState };
  };
  vm.runInNewContext(moduleCode('../src/stores/navigation.ts'), {
    exports, URL, window: browser,
    require: (name) => name === 'zustand' ? { create } : routes.exports,
  });
  const dispose = exports.initRouter();
  return { browser, exports, store: exports.useNavigation, dispose, listeners, entries };
}

const json = (value) => JSON.parse(JSON.stringify(value));

test('dashboard sections survive reload and Back/Forward without changing role', () => {
  const { browser, store } = harness('/dashboard/buyer');
  store.getState().navigateTo('buyer-dashboard', { section: 'notifications' });
  store.getState().navigateTo('buyer-dashboard', { section: 'reports' });
  assert.equal(browser.location.pathname, '/dashboard/buyer/complaints');
  const fresh = harness(browser.location.pathname);
  assert.equal(fresh.store.getState().currentPage, 'buyer-dashboard');
  assert.deepEqual(json(fresh.store.getState().pageData), { section: 'reports' });
  browser.history.back();
  assert.deepEqual(json(store.getState().pageData), { section: 'notifications' });
  browser.history.back();
  assert.equal(store.getState().pageData, null);
  browser.history.forward();
  assert.deepEqual(json(store.getState().pageData), { section: 'notifications' });
});

test('direct links hydrate the page and data used by real page components', () => {
  for (const [url, page, data] of [
    ['/cars/42', 'vehicle-details', { vehicleId: '42' }],
    ['/brands/bmw', 'brand-detail', { brandSlug: 'bmw' }],
    ['/videos/import-guide', 'video-detail', { videoSlug: 'import-guide' }],
    ['/magazine/import-guide', 'article-detail', { articleSlug: 'import-guide' }],
    ['/register?type=agency&ref=ABC', 'register', { registrationType: 'agency', referralCode: 'ABC' }],
  ]) {
    const { store, dispose } = harness(url);
    assert.equal(store.getState().currentPage, page);
    assert.deepEqual(json(store.getState().pageData), data);
    assert.equal(store.getState().isReady, true);
    dispose();
  }
});

test('new navigation, reload, Back and Forward preserve same-page targets and filters', () => {
  const { browser, store, entries } = harness('/');
  store.getState().navigateTo('brand-detail', { brandSlug: 'bmw' });
  store.getState().navigateTo('brand-detail', { brandSlug: 'toyota' });
  assert.equal(browser.location.pathname, '/brands/toyota');
  store.getState().goBack();
  assert.deepEqual(json(store.getState().pageData), { brandSlug: 'bmw' });
  browser.history.forward();
  assert.deepEqual(json(store.getState().pageData), { brandSlug: 'toyota' });
  store.getState().navigateTo('buy', { brands: ['Toyota'], minPrice: 7000000000 });
  const fresh = harness(browser.location.pathname + browser.location.search);
  assert.deepEqual(json(fresh.store.getState().pageData), { brands: ['Toyota'], minPrice: 7000000000 });
  const length = entries.length;
  store.getState().navigateTo('buy', { brands: ['Toyota'], minPrice: 7000000000 });
  assert.equal(entries.length, length, 'duplicate navigation does not create a Back loop');
  assert.equal(browser.history.state.nextInternal, true, 'framework history state is preserved');
});

test('both generations of legacy content/brand links migrate without a new history entry', () => {
  for (const [hash, path, data] of [
    ['#video-detail?slug=guide', '/videos/guide', { videoSlug: 'guide' }],
    ['#article-detail?article=guide', '/magazine/guide', { articleSlug: 'guide' }],
    ['#brand-detail?slug=bmw', '/brands/bmw', { brandSlug: 'bmw' }],
    ['#register?ref=ABC', '/register', { referralCode: 'ABC' }],
  ]) {
    const { browser, store, entries, dispose, listeners } = harness('/' + hash);
    assert.equal(browser.location.pathname, path);
    assert.equal(browser.location.hash, '');
    assert.deepEqual(json(store.getState().pageData), data);
    assert.equal(entries.length, 1);
    dispose();
    assert.equal(listeners.get('popstate').size, 0);
    assert.equal(listeners.get('hashchange').size, 0);
  }
});

test('Back to the initial search URL invalidates an already mounted filter form', () => {
  const { browser, store } = harness('/cars');
  const initialVersion = store.getState().locationVersion;
  browser.history.pushState({ azadgozarIndex: 1 }, '', '/cars?model=Camry&sortBy=cheapest&page=2');
  browser.history.back();
  assert.equal(store.getState().currentPage, 'buy');
  assert.equal(store.getState().pageData, null);
  assert.ok(store.getState().locationVersion > initialVersion);
  browser.history.forward();
  assert.equal(store.getState().pageData.listingFilters.model, 'Camry');
  assert.equal(store.getState().pageData.listingFilters.page, '2');
});
