import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('admin preview queue keeps cancellable same-origin cursor reads', async () => {
  const calls = [], exports = {};
  const source = readFileSync(join(root, 'src/lib/listing-api.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, { exports, URL, require: name => name === '@/lib/api' ? {
    API_BASE_URL: 'http://localhost:8000/api/v1', apiRequest: async (path, options) => { calls.push({ path, ...options }); return { results: [], next: null, previous: null }; },
  } : {} });
  const signal = new AbortController().signal;
  await exports.fetchAdminPendingListings({ nextUrl: 'http://localhost:8000/api/v1/catalog/listings/pending-queue/?cursor=next', signal });
  assert.equal(calls.length, 1); assert.equal(calls[0].path, '/catalog/listings/pending-queue/?cursor=next');
  assert.equal(calls[0].authenticated, true); assert.equal(calls[0].signal, signal);
  assert.throws(() => exports.fetchAdminPendingListings({ nextUrl: 'https://unrelated.invalid/api/v1/catalog/listings/pending-queue/' }), /نشانی صفحهٔ صف/);
});

test('admin can classify an approved listing as regular, instant, or special', () => {
  const page = readFileSync(join(root, 'src/components/pages/AdminDashboardPage.tsx'), 'utf8');
  const api = readFileSync(join(root, 'src/lib/listing-api.ts'), 'utf8');
  assert.match(api, /export type ListingCampaign = 'regular' \| 'instant' \| 'special'/);
  assert.match(api, /JSON\.stringify\(\{ campaign \}\)/);
  assert.match(page, /onApprove\(listing\.id, 'regular'\)/);
  assert.match(page, /onApprove\(listing\.id, 'instant'\)/);
  assert.match(page, /onApprove\(listing\.id, 'special'\)/);
  assert.match(page, /فروش فوری/);
  assert.match(page, /فروش ویژه/);
});

test('role queue requests the next page through a validated URL', () => {
  const page = readFileSync(join(root, 'src/components/pages/AdminDashboardPage.tsx'), 'utf8');
  const api = readFileSync(join(root, 'src/lib/account-api.ts'), 'utf8');
  assert.match(page, /fetchPendingRoleChanges\(\{ nextUrl: url \|\| undefined, signal: controller\.signal \}\)/);
  assert.match(api, /nextUrl\.origin !== apiUrl\.origin/);
  assert.match(api, /next: response\.next/);
  assert.match(api, /previous: response\.previous/);
  assert.match(page, /صفحه‌بندی درخواست‌های نقش/);
});

test('business and upgrade queues can load beyond their first cursor page', () => {
  const page = readFileSync(join(root, 'src/components/business/AdminBusinessPanel.tsx'), 'utf8');
  const api = readFileSync(join(root, 'src/lib/business-api.ts'), 'utf8');
  assert.match(page, /fetchAdminBusinesses\(\{ kind, nextUrl: url \|\| undefined, signal \}\)/);
  assert.match(page, /fetchAdminSubscriptions\('pending', url \|\| undefined, signal\)/);
  assert.match(api, /cursor\.origin !== base\.origin/);
  assert.match(page, /businessPage\.previous/);
  assert.match(page, /subscriptionPage\.previous/);
});
