import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const cases = JSON.parse(readFileSync(new URL('../../backend/tests/fixtures/indexing-policy-cases.json', import.meta.url), 'utf8'));
const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const seo = {}; vm.runInNewContext(compile('../src/lib/seo.ts'), { exports: seo });

test('personal indexing policy agrees with the Django route corpus, including encoded and query variants', () => {
  for (const path of cases.private) assert.equal(seo.isPrivateSeoPath(path), true, path);
  for (const path of cases.public) assert.equal(seo.isPrivateSeoPath(path), false, path);
  assert.equal(seo.PRIVATE_ROBOTS, 'noindex, nofollow');
});

test('SSR metadata forbids personal canonical/social inheritance and never asks for public metadata', async () => {
  const exports = {}; let calls = 0;
  vm.runInNewContext(compile('../src/app/[...path]/page.tsx'), { exports, require: name => name.includes('server-seo') ? { readServerSeo: () => { calls++; throw new Error('Private metadata API call'); } } : name.endsWith('/seo') ? seo : {} });
  for (const path of cases.private) {
    const metadata = await exports.generateMetadata({ params: Promise.resolve({ path: path.split(/[?#]/)[0].split('/').filter(Boolean) }) });
    assert.equal(metadata.robots, seo.PRIVATE_ROBOTS, path);
    assert.equal(metadata.alternates.canonical, null); assert.equal(metadata.openGraph, null); assert.equal(metadata.twitter, null);
  }
  assert.equal(calls, 0);
});

test('GET and HEAD personal documents receive noindex and private/no-store before any backend request', async () => {
  const exports = {}; let calls = 0;
  vm.runInNewContext(compile('../src/proxy.ts'), { exports, process: { env: {} }, require: name => name === 'next/server' ? { NextResponse: { next: options => options } } : name.endsWith('/seo') ? seo : { publicDocumentStatus: () => { calls++; throw new Error('Unexpected personal existence probe'); } } });
  for (const path of cases.private) for (const method of ['GET', 'HEAD']) {
    const response = await exports.proxy({ method, nextUrl: { pathname: path } });
    assert.equal(response.headers['X-Robots-Tag'], seo.PRIVATE_ROBOTS, path);
    assert.equal(response.headers['Cache-Control'], 'private, no-store');
  }
  const newsletter = await exports.proxy({ method: 'GET', nextUrl: { pathname: '/newsletter/unsubscribe' } });
  assert.equal(newsletter.headers['Referrer-Policy'], 'no-referrer');
  assert.equal(calls, 0);
});

test('client metadata respects the real personal URL even when the router falls back to the home page', () => {
  for (const actualPath of ['/%77allet', '/dashboard/not-a-role', '/newsletter/unknown']) {
    const exports = {}, values = {}; let requests = 0, dependencies;
    const document = { title: '', querySelectorAll: () => [], head: { append: element => { values[element.name] = element.content; } }, createElement: () => ({ setAttribute(key, value) { this[key] = value; } }) };
    vm.runInNewContext(compile('../src/components/ContentSeoHead.tsx'), { exports, document, window: { location: { pathname: actualPath } }, AbortController, require: name => {
      if (name === 'react') return { useEffect: (effect, deps) => { dependencies = deps; effect(); } };
      if (name.endsWith('/navigation')) return { useNavigation: select => select({ currentPage: 'home', isReady: true, locationVersion: 42 }) };
      if (name.endsWith('/routes')) return { buildPageUrl: () => '/' };
      if (name.endsWith('/seo')) return seo;
      return { apiRequest: () => { requests++; throw new Error('No public metadata for an actual personal URL'); } };
    } });
    exports.ContentSeoHead();
    assert.equal(values.robots, seo.PRIVATE_ROBOTS, actualPath); assert.equal(requests, 0);
    assert(dependencies.includes(42), 'Native-router URL changes must invalidate the metadata effect');
  }
});
