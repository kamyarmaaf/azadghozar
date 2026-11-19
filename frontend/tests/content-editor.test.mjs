import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function load(file, dependencies = {}) {
  const exports = {};
  const source = readFileSync(new URL('../src/lib/' + file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  vm.runInNewContext(code, { exports, FormData, File, window: dependencies.window,
    require: (name) => dependencies[name] || {},
  });
  return exports;
}
const { prepareContentForm } = load('content-editor-form.ts');

test('a mounted consumer can read the resolved public configuration without flashing a default banner', async () => {
  const result = { banners: [{ id: 3, title: 'Saved slide' }] };
  const api = load('operations-api.ts', { './api': { apiRequest: async () => result } });
  assert.equal(api.peekPublicConfiguration(), null);
  await api.getPublicConfiguration();
  assert.equal(api.peekPublicConfiguration(), result);
  api.invalidatePublicConfiguration();
  assert.equal(api.peekPublicConfiguration(), null);
});

test('a stale configuration response cannot replace a newer resolved snapshot', async () => {
  let resolveOld; let calls = 0;
  const old = new Promise(resolve => { resolveOld = resolve; });
  const api = load('operations-api.ts', { './api': { apiRequest: () => ++calls === 1 ? old : Promise.resolve({ version: 2 }) } });
  const first = api.getPublicConfiguration();
  api.invalidatePublicConfiguration();
  await api.getPublicConfiguration();
  resolveOld({ version: 1 }); await first;
  assert.equal(api.peekPublicConfiguration().version, 2);
});

test('creating content preserves server defaults and explicitly saves an unchecked publish checkbox', () => {
  const form = new FormData();
  form.set('author', '');
  form.set('title', 'New article');
  form.set('id', '123');
  prepareContentForm(form, {
    title: { type: 'string', required: true },
    author: { type: 'string', required: false },
    is_published: { type: 'boolean' },
    id: { type: 'integer', read_only: true },
  }, false);
  assert.equal(form.get('author'), null);
  assert.equal(form.get('is_published'), 'false');
  assert.equal(form.get('title'), 'New article');
  assert.equal(form.get('id'), null);
});

test('editing content can unpublish, clear optional text and retain the current uploaded file', () => {
  const form = new FormData();
  form.set('description', '');
  form.set('thumbnail', new File([], ''));
  prepareContentForm(form, {
    description: { type: 'string', required: false },
    thumbnail: { type: 'image upload', required: true },
    is_published: { type: 'boolean' },
  }, true);
  assert.equal(form.get('description'), '');
  assert.equal(form.get('thumbnail'), null);
  assert.equal(form.get('is_published'), 'false');
});

test('a selected upload and publish choice survive form preparation', () => {
  const form = new FormData();
  form.set('video', new File(['video'], 'clip.mp4', { type: 'video/mp4' }));
  form.set('is_published', 'on');
  prepareContentForm(form, { video: { type: 'file upload' }, is_published: { type: 'boolean' } }, true);
  assert.equal(form.get('video').size, 5);
  assert.equal(form.get('is_published'), 'true');
});

test('saving banner configuration invalidates the cached public data', async () => {
  let calls = 0;
  const api = load('operations-api.ts', { './api': {
    apiRequest: async () => ({ version: ++calls }),
  } });
  assert.equal((await api.getPublicConfiguration()).version, 1);
  assert.equal((await api.getPublicConfiguration()).version, 1);
  api.invalidatePublicConfiguration();
  assert.equal((await api.getPublicConfiguration()).version, 2);
  assert.equal(calls, 2);
});


test('public configuration listeners share one refreshed request and unsubscribe cleanly', async () => {
  let calls = 0;
  const api = load('operations-api.ts', { './api': { apiRequest: async () => ({ version: ++calls }) } });
  await api.getPublicConfiguration();
  const updates = [];
  const stopFirst = api.subscribePublicConfiguration(() => updates.push(api.getPublicConfiguration()));
  const stopSecond = api.subscribePublicConfiguration(() => updates.push(api.getPublicConfiguration()));
  api.invalidatePublicConfiguration();
  assert.equal(updates.length, 2);
  assert.equal(updates[0], updates[1]);
  assert.equal((await updates[0]).version, 2);
  stopFirst(); stopSecond(); api.invalidatePublicConfiguration();
  assert.equal(updates.length, 2);
});

test('storage changes refresh every subscriber once using one shared storage listener', async () => {
  const handlers = new Set(); let calls = 0;
  const api = load('operations-api.ts', { window: {
    addEventListener: (_, handler) => handlers.add(handler), removeEventListener: (_, handler) => handlers.delete(handler),
    localStorage: { setItem() {} },
  }, './api': { apiRequest: async () => ({ version: ++calls }) } });
  await api.getPublicConfiguration();
  const updates = [];
  const a = api.subscribePublicConfiguration(() => updates.push(api.getPublicConfiguration()));
  const b = api.subscribePublicConfiguration(() => updates.push(api.getPublicConfiguration()));
  assert.equal(handlers.size, 1);
  for (const handler of handlers) handler({ key: 'unrelated' });
  assert.equal(updates.length, 0);
  for (const handler of handlers) handler({ key: 'azadgozar-public-configuration-revision' });
  assert.equal(updates.length, 2); assert.equal(updates[0], updates[1]);
  assert.equal((await updates[0]).version, 2);
  a(); b(); assert.equal(handlers.size, 0);
});

test('a late failed public request does not evict a newer cached request', async () => {
  let failOld;
  const old = new Promise((_, reject) => { failOld = reject; });
  let calls = 0;
  const api = load('operations-api.ts', { './api': { apiRequest: () => ++calls === 1 ? old : Promise.resolve({ version: 2 }) } });
  const first = api.getPublicConfiguration();
  api.invalidatePublicConfiguration();
  const current = api.getPublicConfiguration();
  failOld(new Error('Old network failure'));
  await assert.rejects(first, /Old network failure/);
  assert.equal(api.getPublicConfiguration(), current);
  assert.equal((await current).version, 2); assert.equal(calls, 2);
});

test('upload validation rejects oversized media before a request and accepts supported files', () => {
  const { validateContentUploads } = load('content-editor-form.ts');
  const fields = { image: { type: 'image upload' }, video: { type: 'file upload' } };
  const form = new FormData();
  form.set('image', new File(['image'], 'cover.webp'));
  assert.equal(validateContentUploads(form, fields), '');
  form.set('video', new File(['video'], 'clip.avi'));
  assert.match(validateContentUploads(form, fields), /MP4/);
  const oversized = new File(['image'], 'large.png');
  Object.defineProperty(oversized, 'size', { value: 11 * 1024 * 1024 });
  form.delete('video'); form.set('image', oversized);
  assert.notEqual(validateContentUploads(form, fields), '');
  form.set('image', new File([], ''));
  assert.equal(validateContentUploads(form, fields), '');
});
