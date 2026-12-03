import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toMarkdown } from 'mdast-util-to-markdown';
function load(file, dependencies) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, URL, URLSearchParams, FormData, File, require: name => dependencies[name] });
  return exports;
}
const urls = load('article-image-url.ts', {});
const markdown = load('article-markdown.ts', { 'mdast-util-from-markdown': { fromMarkdown }, 'mdast-util-to-markdown': { toMarkdown }, './article-image-url': urls });
test('image alt and captions round trip with punctuation and Persian characters', () => {
  const image = { url: '/media/content/article-images/a.webp', alt: 'خودروی [آبی] \\ خاص', title: 'توضیح "تصویر" و پرانتز (۱)' };
  const text = markdown.articleImageMarkdown(image), result = markdown.articleImages(text)[0];
  for (const key of ['url', 'alt', 'title']) assert.equal(result[key], image[key]);
});
test('image operations retain surrounding Markdown, links, code blocks and other images', () => {
  const before = '## عنوان\n\n**متن** [لینک](/cars)\n\n', image = '![اول](/media/a.webp "عنوان")', after = '\n\nپایان\n\n```text\n![not an image](/fake)\n```\n\n![آخر](/media/b.webp)\n';
  const text = before + image + after, images = markdown.articleImages(text);
  assert.equal(images.length, 2);
  assert.equal(markdown.replaceArticleImage(text, images[0], ''), before + after);
  assert.equal(markdown.replaceArticleImage(text, images[0], 'replacement'), before + 'replacement' + after);
});
test('standalone images can move over adjacent blocks and return without content loss', () => {
  const text = '## عنوان\n\n![اول](/media/a.webp)\n\nپاراگراف آخر\n';
  const moved = markdown.moveArticleImage(text, markdown.articleImages(text)[0], 1);
  assert.equal(moved, '## عنوان\n\nپاراگراف آخر\n\n![اول](/media/a.webp)\n');
  assert.equal(markdown.moveArticleImage(moved, markdown.articleImages(moved)[0], -1), text);
  const inline = 'متن ![تصویر](/media/a.webp) ادامه';
  assert.equal(markdown.articleImages(inline)[0].block, null);
  assert.equal(markdown.moveArticleImage(inline, markdown.articleImages(inline)[0], 1), inline);
});
test('unsafe image URLs cannot enter image settings and rendering', () => {
  for (const url of ['javascript:alert(1)', 'data:image/svg+xml,<svg/>', '//outside.example/a', '/\\outside.example/a', 'https://user:pass@example.com/a', 'https://example.com/\nfile']) assert.equal(urls.safeArticleImageUrl(url), '');
  assert.equal(urls.safeArticleImageUrl('https://example.com/photo.webp'), 'https://example.com/photo.webp');
  assert.throws(() => markdown.articleImageMarkdown({ url: 'javascript:alert(1)', alt: '', title: '' }), /آدرس تصویر/);
});
function harness() {
  const calls = []; let session = 1, response;
  const api = load('article-images-api.ts', { './api': { getAuthSessionVersion: () => session, apiRequest: async (path, options) => { calls.push({ path, options }); return typeof response === 'function' ? response() : response; } } });
  return { api, calls, respond(value) { response = value; }, switchAccount() { session++; } };
}
const asset = { id: 1, url: '/media/a.webp', alt_text: 'تصویر', original_name: 'a.png', width: 100, height: 100, size: 1200 };
test('image library reads are bounded, searchable, authenticated and cancellable', async () => {
  const env = harness(), signal = new AbortController().signal;
  env.respond({ results: [asset], count: 40, next: '?page=3' });
  await env.api.listArticleImages(2, '  خودرو  ', signal);
  const call = env.calls[0], url = new URL(call.path, 'https://synthetic.invalid');
  assert.equal(url.searchParams.get('page'), '2'); assert.equal(url.searchParams.get('q'), 'خودرو');
  assert.equal(call.options.signal, signal); assert.equal(call.options.authenticated, true); assert.equal(call.options.cache, 'no-store');
  for (const value of [{ results: Array(21).fill(asset), count: 21 }, { results: [{}], count: 1 }, { results: [], count: -1 }]) { env.respond(value); await assert.rejects(env.api.listArticleImages(1, '', signal), /کتابخانه/); }
});
test('uploads validate size and format and use FormData without exposing another session', async () => {
  const env = harness(), signal = new AbortController().signal; env.respond(asset);
  await env.api.uploadArticleImage(new File(['image'], 'a.png', { type: 'image/png' }), 'Alt', signal);
  assert.equal(env.calls[0].options.body.get('alt_text'), 'Alt'); assert.equal(env.calls[0].options.method, 'POST');
  await assert.rejects(env.api.uploadArticleImage(new File(['svg'], 'a.svg'), '', signal), /۵ مگابایت/);
  let finish; env.respond(() => new Promise(resolve => { finish = resolve; }));
  const pending = env.api.listArticleImages(1, '', signal); env.switchAccount(); finish({ results: [asset], count: 1 });
  await assert.rejects(pending, /حساب کاربری تغییر کرده/);
});
