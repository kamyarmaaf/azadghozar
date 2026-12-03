import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const row = { id: 12, name: 'Catalog test', slug: 'catalog-test', is_active: true, updated_at: '2026-12-03T08:00:00Z' };
const query = { page: 3, q: '  مدل ویژه  ', active: 'false', ordering: 'newest', parent: 8 };
function harness() {
  const exports = {}, calls = []; let session = 1, response = { results: [row], count: 60, next: '?page=4', previous: '?page=2' };
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/admin-catalog-api.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, URLSearchParams, require: () => ({ getAuthSessionVersion: () => session, apiRequest: async (path, options) => { calls.push({ path, options }); return typeof response === 'function' ? response() : response; } }) });
  return { api: exports, calls, respond(value) { response = value; }, changeAccount() { session++; } };
}
test('catalog filtering happens on the server with bounded pages and a cancellable authenticated read', async () => {
  const env = harness(), signal = new AbortController().signal;
  const result = await env.api.fetchAdminCatalog('models', query, signal);
  const url = new URL(env.calls[0].path, 'https://synthetic.invalid');
  for (const [key, value] of Object.entries({ page: '3', page_size: '20', q: 'مدل ویژه', active: 'false', ordering: 'newest', brand: '8' })) assert.equal(url.searchParams.get(key), value);
  assert.equal(result.results.length, 1); assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].options.signal, signal); assert.equal(env.calls[0].options.authenticated, true); assert.equal(env.calls[0].options.cache, 'no-store');
  await env.api.fetchAdminCatalog('trims', query, signal);
  assert.equal(new URL(env.calls[1].path, 'https://synthetic.invalid').searchParams.get('model'), '8');
  await env.api.fetchAdminCatalog('brands', query, signal);
  assert.equal(new URL(env.calls[2].path, 'https://synthetic.invalid').searchParams.has('brand'), false);
  await assert.rejects(env.api.fetchAdminCatalog('../settings', query, signal), /بخش کاتالوگ/);
});
test('malformed, incomplete and oversized catalog responses show errors instead of a partial editor', async () => {
  const env = harness();
  for (const payload of [null, { detail: 'unavailable' }, { results: [row], count: -1 }, { results: Array(21).fill(row), count: 21 }, { results: [{ ...row, updated_at: 'invalid' }], count: 1 }, { results: [{ ...row, id: -1 }], count: 1 }]) {
    env.respond(payload); await assert.rejects(env.api.fetchAdminCatalog('brands', query, new AbortController().signal), /فهرست کاتالوگ/);
  }
});
test('editing sends a version and preserves immutable URLs and parent relationships', async () => {
  const env = harness(), form = new FormData();
  form.set('slug', 'changed'); form.set('brand', '99'); form.set('vehicle_model', '99'); form.set('name_fa', 'نام فارسی');
  await env.api.saveCatalogRecord('models', row, form);
  assert.equal(env.calls[0].path, '/catalog/models/catalog-test/'); assert.equal(env.calls[0].options.method, 'PATCH');
  assert.equal(form.get('expected_updated_at'), row.updated_at); assert.equal(form.get('name_fa'), 'نام فارسی');
  for (const key of ['slug', 'brand', 'vehicle_model']) assert.equal(form.has(key), false);
  const create = new FormData(); create.set('slug', 'new-test'); create.set('brand', '8');
  await env.api.saveCatalogRecord('models', null, create);
  assert.equal(env.calls[1].path, '/catalog/models/'); assert.equal(env.calls[1].options.method, 'POST');
  assert.equal(create.get('brand'), '8'); assert.equal(create.get('slug'), 'new-test'); assert.equal(create.has('expected_updated_at'), false);
});
test('detail URLs use the correct slug or primary key and reject another record', async () => {
  const env = harness(), signal = new AbortController().signal; env.respond(row);
  await env.api.reloadCatalogRecord('brands', row, signal); assert.equal(env.calls[0].path, '/catalog/brands/catalog-test/');
  await env.api.reloadCatalogRecord('body-types', row, signal); assert.equal(env.calls[1].path, '/catalog/body-types/12/');
  env.respond({ ...row, id: 13 }); await assert.rejects(env.api.reloadCatalogRecord('trims', row, signal), /رکورد کاتالوگ/);
});
test('empty or invalid OPTIONS schemas cannot render an incomplete creation form', async () => {
  const env = harness(), signal = new AbortController().signal;
  for (const fields of [undefined, {}, [], 'unexpected']) { env.respond({ actions: { POST: fields } }); await assert.rejects(env.api.fetchCatalogSchema('models', signal), /فرم مدیریت/); }
  env.respond({ actions: { POST: { name: { type: 'string', required: true } } } });
  const fields = await env.api.fetchCatalogSchema('models', signal); assert.equal(fields.name.required, true); assert.equal(env.calls.at(-1).options.method, 'OPTIONS');
});
test('an old account cannot populate a catalog response after the session changes', async () => {
  const env = harness(); let complete; env.respond(() => new Promise(resolve => { complete = resolve; }));
  const pending = env.api.reloadCatalogRecord('brands', row, new AbortController().signal); env.changeAccount(); complete(row);
  await assert.rejects(pending, /حساب کاربری تغییر کرده/);
});
