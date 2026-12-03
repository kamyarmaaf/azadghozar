import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import { renderToString } from 'react-dom/server';
import ts from 'typescript';

function load(path, globals = {}, react = React) {
  const exports = {};
  const source = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, { exports, require: () => react, ...globals });
  return exports;
}

const { useInputsChanged } = load('../src/hooks/use-inputs-changed.ts');

test('query resets settle before children render and unrelated draft updates do not reset the query again', () => {
  let resets = 0;
  function Form() {
    const [data, setData] = React.useState('old results');
    const [draft, setDraft] = React.useState('');
    if (useInputsChanged([17, 'active'])) { resets++; setData('current query'); }
    if (!draft) setDraft('unsaved user text');
    return React.createElement('p', null, data + ' / ' + draft);
  }
  assert.equal(renderToString(React.createElement(Form)), '<p>current query / unsaved user text</p>');
  assert.equal(resets, 1);
});

test('a changed page resets once more without an effect waterfall or an infinite render loop', () => {
  let resets = 0;
  function Pages() {
    const [page, setPage] = React.useState(1);
    const [data, setData] = React.useState('');
    if (useInputsChanged([page])) { resets++; setData('page ' + page); }
    if (page === 1 && data === 'page 1') setPage(2);
    return React.createElement('p', null, data);
  }
  assert.equal(renderToString(React.createElement(Pages)), '<p>page 2</p>');
  assert.equal(resets, 2);
});

test('expiry displays share one clock timer, preserve a deterministic server snapshot and stop when unused', () => {
  let clock = 1000, subscriptions, tick, timers = 0, stops = 0, notifications = 0;
  const { useClock } = load('../src/hooks/use-clock.ts', {
    Date: { now: () => clock },
    setInterval: (callback, delay) => { timers++; tick = callback; assert.equal(delay, 30000); return 1; },
    clearInterval: () => { stops++; },
  }, { useSyncExternalStore: (...args) => { subscriptions = args; return args[2](); } });
  assert.equal(useClock(), 0);
  const [subscribe, snapshot, serverSnapshot] = subscriptions;
  const first = subscribe(() => notifications++), second = subscribe(() => notifications++);
  assert.equal(timers, 1); assert.equal(snapshot(), 1000); assert.equal(serverSnapshot(), 0);
  clock = 2000; tick(); assert.equal(snapshot(), 2000); assert.equal(notifications, 2);
  first(); assert.equal(stops, 0); second(); assert.equal(stops, 1);
});
