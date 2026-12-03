import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
function harness() {
  const exports = {}, calls = []; let session = 1, response = { results: [], count: 0, next: null, previous: null };
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/admin-content-api.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, URLSearchParams, require: () => ({ getAuthSessionVersion: () => session, apiRequest: async (path, options) => { calls.push({ path, options }); return typeof response === 'function' ? response() : response; } }) });
  return { api: exports, calls, respond(value) { response = value; }, changeAccount() { session++; } };
}
const query = { q: '  خودرو ویژه  ', publication: 'draft', category: 'news', indexing: 'noindex', media: 'video', ordering: 'oldest', page: 3 };
test('CMS server queries include page, search, publication, category, indexing and ordering', async () => {
  const env = harness(), signal = new AbortController().signal; await env.api.getAdminContentPage('articles', query, signal);
  const url = new URL(env.calls[0].path, 'https://synthetic.invalid');
  assert.equal(url.pathname, '/operations/articles/');
  for (const [key, value] of Object.entries({ q: 'خودرو ویژه', page: '3', publication: 'draft', category: 'news', indexing: 'noindex', ordering: 'oldest' })) assert.equal(url.searchParams.get(key), value);
  assert.equal(url.searchParams.has('media'), false); assert.equal(env.calls[0].options.signal, signal); assert.equal(env.calls[0].options.cache, 'no-store'); assert.equal(env.calls[0].options.authenticated, true); assert.equal(env.calls.length, 1);
});
test('FAQ, banner and permit queries never send filters for unrelated resources', () => {
  const { api } = harness(), faq = new URL(api.contentListPath('faqs', query), 'https://synthetic.invalid'), banner = new URL(api.contentListPath('banners', query), 'https://synthetic.invalid');
  assert.equal(faq.searchParams.has('indexing'), false); assert.equal(faq.searchParams.has('media'), false);
  assert.equal(banner.searchParams.get('media'), 'video'); assert.equal(banner.searchParams.has('category'), false); assert.equal(banner.searchParams.has('indexing'), false);
  assert.equal(api.contentListPath('permits', query), '/operations/permits/?page=3');
});
test('default filters preserve a clean page-one URL and invalid resource paths are rejected', () => {
  const { api } = harness(); assert.equal(api.contentListPath('articles', api.emptyContentQuery), '/operations/articles/?page=1');
  assert.throws(() => api.contentListPath('../settings', query), /بخش محتوا/);
});
test('editor schemas and complete details are fetched separately and support cancellation', async () => {
  const env = harness(), signal = new AbortController().signal;
  env.respond({ actions: { POST: { content: { type: 'string' }, canonical_url: { type: 'url' } } } });
  const schema = await env.api.getAdminContentSchema('articles', signal); assert(schema.content); assert.equal(env.calls[0].options.method, 'OPTIONS');
  env.respond({ id: 42, content: 'full body', canonical_url: 'https://synthetic.invalid/original' });
  const detail = await env.api.getAdminContentDetail('articles', 42, signal); assert.equal(detail.content, 'full body'); assert.equal(env.calls[1].path, '/operations/articles/42/'); assert.equal(env.calls[1].options.signal, signal);
});
test('wrong-record details and missing editor schemas cannot open a partial editor', async () => {
  const env = harness(); env.respond({ id: 43 }); await assert.rejects(env.api.getAdminContentDetail('videos', 42, new AbortController().signal), /اطلاعات کامل/);
  env.respond({ actions: { POST: {} } }); await assert.rejects(env.api.getAdminContentSchema('articles', new AbortController().signal), /فرم ثبت/);
});
test('malformed or unbounded CMS lists produce explicit errors', async () => {
  const env = harness();
  for (const payload of [{ detail: 'upstream failed' }, { results: [], count: -1, next: null }, { results: Array(21).fill({ id: 1 }), count: 21, next: null }]) {
    env.respond(payload); await assert.rejects(env.api.getAdminContentPage('articles', query, new AbortController().signal), /پاسخ فهرست/);
  }
});
test('late CMS details cannot populate another account', async () => {
  const env = harness(); let finish; env.respond(() => new Promise(resolve => { finish = resolve; }));
  const pending = env.api.getAdminContentDetail('articles', 42, new AbortController().signal); env.changeAccount(); finish({ id: 42, content: 'old account' });
  await assert.rejects(pending, /حساب کاربری تغییر کرده/);
});
