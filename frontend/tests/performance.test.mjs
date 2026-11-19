import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/request-timeout.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { withRequestTimeout } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

test('network failure has a readable message while caller cancellation stays an abort', async () => {
  await assert.rejects(
    withRequestTimeout(async () => { throw new TypeError('Failed to fetch'); }, 100),
    /ارتباط با سرور برقرار نشد/,
  );
});
const pending = signal => new Promise((resolve, reject) => {
  if (signal.aborted) reject(signal.reason);
  else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
});

test('an unresponsive request is aborted and produces a retryable message', async () => {
  await assert.rejects(withRequestTimeout(pending, 15), /پاسخ سرور/);
});
test('successful responses are preserved', async () => {
  assert.deepEqual(await withRequestTimeout(async () => ({ results: [1] }), 100), { results: [1] });
});
test('caller cancellation remains cancellation rather than a timeout', async () => {
  const controller = new AbortController();
  const request = withRequestTimeout(pending, 1000, controller.signal);
  controller.abort();
  await assert.rejects(request, { name: 'AbortError' });
});
test('a caller that already cancelled is respected', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(withRequestTimeout(pending, 1000, controller.signal), { name: 'AbortError' });
});
test('home entry does not eagerly import dashboard and editor pages', () => {
  const entry = readFileSync(new URL('../src/app/page.tsx', import.meta.url), 'utf8');
  const ast = ts.createSourceFile('page.tsx', entry, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const eager = ast.statements.filter(ts.isImportDeclaration).map(node => node.moduleSpecifier.text);
  assert.equal(eager.some(path => path.startsWith('@/components/pages/')), false);
});
