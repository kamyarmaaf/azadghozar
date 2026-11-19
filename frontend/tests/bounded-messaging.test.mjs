import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function load(path, imports = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/' + path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, URL, URLSearchParams, Error, require: name => imports[name] });
  return exports;
}
const message = (id, read_at = null) => ({ id, text: 'message ' + id, read_at, sender_id: 1, created_at: '2026-10-24T12:00:00Z', client_message_id: null });

test('a long realtime session retains only the latest fifty unique messages', () => {
  const { mergeMessageWindow } = load('message-window.ts');
  let window = [];
  for (let id = 1; id <= 2000; id++) {
    window = mergeMessageWindow(window, [message(id), message(id)]);
    assert(window.length <= 50);
  }
  assert.deepEqual(Array.from(window, item => item.id), Array.from({ length: 50 }, (_, i) => i + 1951));
});

test('overlapping HTTP and socket replies preserve read receipts without mutating inputs', () => {
  const { mergeMessageWindow } = load('message-window.ts');
  const current = [message(4, 'read'), message(5)];
  const incoming = [message(4), message(3)];
  const result = mergeMessageWindow(current, incoming);
  assert.deepEqual(Array.from(result, item => item.id), [3, 4, 5]);
  assert.equal(result.find(item => item.id === 4).read_at, 'read');
  assert.equal(current.length, 2); assert.equal(incoming[0].read_at, null);
});

test('messages and conversations forward cancellation and request bounded server pages', async () => {
  const calls = [];
  const api = load('listing-messages-api.ts', { '@/lib/api': { apiRequest: async (path, options) => { calls.push({ path, options }); }, API_BASE_URL: 'http://localhost:8000/api/v1' } });
  const controller = new AbortController();
  await api.fetchListingConversations(2, controller.signal);
  await api.fetchListingMessages(44, 3, controller.signal);
  await api.openListingConversation(5, controller.signal);
  await api.markListingMessagesRead(44, 100, controller.signal);
  assert.match(calls[0].path, /page=2&page_size=20/);
  assert.match(calls[1].path, /44\/messages\/\?page=3&page_size=50/);
  assert(calls.every(call => call.options.signal === controller.signal));
});

test('visit cursors stay on their exact authenticated endpoint and cannot enlarge pages', async () => {
  const calls = [];
  const api = load('visit-request-api.ts', { '@/lib/api': { API_BASE_URL: 'https://example.test/api/v1', apiRequest: async (path, options) => calls.push({ path, options }) } });
  const controller = new AbortController();
  await api.fetchMyListingVisitRequests('https://example.test/api/v1/service-requests/visits/mine/?cursor=abc&page_size=100', controller.signal);
  assert.equal(calls[0].path, '/service-requests/visits/mine/?cursor=abc&page_size=20');
  assert.equal(calls[0].options.signal, controller.signal);
  for (const url of ['https://other.test/api/v1/service-requests/visits/mine/', 'https://example.test/api/v1/service-requests/visits/managed/', 'https://example.test/api/v1/auth/admin-users/']) {
    assert.throws(() => api.fetchMyListingVisitRequests(url, controller.signal));
  }
  assert.equal(calls.length, 1);
});
