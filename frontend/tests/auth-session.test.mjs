import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require = createRequire(import.meta.url);
function load(path, mocks = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, console, require: (name) => mocks[name] ?? require(name) });
  return exports;
}
function deferred() { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; }
class ApiError extends Error { constructor(message, status) { super(message); this.status=status; } }
function harness(backend = {}) {
  let version = 1, token = 'refresh';
  const api = { ApiError, getAuthSessionVersion: () => version, getRefreshToken: () => token };
  const noop = { getState: () => ({ reset() {} }) };
  const auth = load('../src/stores/auth.ts', {
    '@/lib/api': api,
    '@/lib/account-api': { clearSession: () => { version++; token=null; }, ...backend },
    '@/stores/favorites': { useFavorites: noop }, '@/stores/notifications': { useNotifications: noop },
    'zustand/middleware': { persist: (initializer) => initializer },
  }).useAuth;
  auth.setState({ currentUser: { id: 1, role: 'buyer' }, isAuthenticated: true });
  return { auth, switchAccount() { version++; token='second-refresh'; auth.setState({ currentUser: { id: 2 }, isAuthenticated: true }); } };
}
test('delayed session refresh cannot restore a logged-out account', async () => {
  const pending = deferred(); const { auth } = harness({ fetchCurrentUser: () => pending.promise });
  const request = auth.getState().refreshSession(); auth.getState().logout();
  pending.resolve({ id: 1 }); await request;
  assert.equal(auth.getState().currentUser, null); assert.equal(auth.getState().isAuthenticated, false);
});
test('failed old refresh cannot log out the next account', async () => {
  const pending = deferred(); const { auth, switchAccount } = harness({ fetchCurrentUser: () => pending.promise });
  const request = auth.getState().refreshSession(); switchAccount();
  pending.reject(new ApiError('Expired', 401)); await request;
  assert.equal(auth.getState().currentUser.id, 2); assert.equal(auth.getState().isAuthenticated, true);
});
test('temporary network failure keeps the session; a rejected session clears it', async () => {
  let failure = new Error('Offline'); const { auth } = harness({ fetchCurrentUser: async () => { throw failure; } });
  await auth.getState().refreshSession(); assert.equal(auth.getState().currentUser.id, 1);
  failure = new ApiError('Expired', 401); await auth.getState().refreshSession();
  assert.equal(auth.getState().currentUser, null);
});
test('old referral and role responses cannot leak into the next account', async () => {
  const referral = deferred(), roles = deferred();
  const { auth, switchAccount } = harness({ fetchReferralStats: () => referral.promise, fetchMyRoleChanges: () => roles.promise });
  const a = auth.getState().loadReferralState(), b = auth.getState().loadRoleChanges(); switchAccount();
  referral.resolve({ availableCredit: 900 }); roles.resolve([{ id: 'old' }]); await Promise.all([a,b]);
  assert.equal(auth.getState().referral.availableCredit, 0); assert.equal(auth.getState().pendingRoleChange, null);
});
test('dashboard routes require the matching role while business members retain access', () => {
  const { dashboardAccess } = load('../src/lib/dashboard-access.ts');
  assert.equal(dashboardAccess('admin-dashboard', { role: 'buyer' }), false);
  assert.equal(dashboardAccess('expert-dashboard', null), false);
  assert.equal(dashboardAccess('expert-dashboard', { role: 'expert' }), true);
  assert.equal(dashboardAccess('org-panel', { role: 'free_zone_supervisor' }), true);
  assert.equal(dashboardAccess('gallery-dashboard', { role: 'buyer', businessAccess: { id: 1 } }), true);
  assert.equal(dashboardAccess('buy', null), true);
});
test('Persian and Arabic digits normalize without altering password characters', () => {
  const { normalizeAuthDigits } = load('../src/lib/auth-input.ts');
  assert.equal(normalizeAuthDigits('۰۹۱۲٣٤٥۶۷۸۹'), '09123456789');
});


test('late login response cannot save tokens after logout', async () => {
  let version = '1', saved = false;
  const pending = deferred();
  const accounts = load('../src/lib/account-api.ts', { '@/lib/api': {
    ApiError, apiRequest: () => pending.promise, getAuthSessionVersion: () => version,
    saveAuthTokens: () => { saved = true; }, resolveMediaUrl: value => value,
  } });
  const login = accounts.passwordLogin('buyer', 'password');
  version = '2';
  pending.resolve({ access: 'old-access', refresh: 'old-refresh', user: { id: 1 } });
  await assert.rejects(login, error => error.status === 409);
  assert.equal(saved, false);
});


test('switching accounts immediately clears the previous referral and role data', () => {
  const { auth, switchAccount } = harness();
  auth.setState({ referral: { availableCredit: 900 }, pendingRoleChange: { id: 'old' } });
  switchAccount();
  assert.equal(auth.getState().referral.availableCredit, 0);
  assert.equal(auth.getState().pendingRoleChange, null);
});


test('profile and media saves run in order and retain the latest combined user', async () => {
  const first = deferred(); const calls = [];
  const { auth } = harness({
    updateCurrentUserProfile: () => { calls.push('profile'); return first.promise; },
    updateBusinessMedia: async () => { calls.push('media'); return { id: 1, firstName: 'Saved', businessLogo: 'new.webp' }; },
  });
  const profile = auth.getState().updateProfile({ firstName: 'Saved' });
  const media = auth.getState().updateBusinessImages({});
  await Promise.resolve();
  assert.deepEqual(calls, ['profile']);
  first.resolve({ id: 1, firstName: 'Saved', businessLogo: 'old.webp' });
  await Promise.all([profile, media]);
  assert.deepEqual(calls, ['profile', 'media']);
  assert.equal(auth.getState().currentUser.firstName, 'Saved');
  assert.equal(auth.getState().currentUser.businessLogo, 'new.webp');
});
test('queued profile changes never get sent after logout', async () => {
  const first = deferred(); let secondSent = false;
  const { auth } = harness({ updateCurrentUserProfile: () => first.promise,
    updateBusinessMedia: async () => { secondSent = true; return { id: 1 }; } });
  const a = auth.getState().updateProfile({});
  const b = auth.getState().updateBusinessImages({});
  await Promise.resolve(); auth.getState().logout(); first.resolve({ id: 1 });
  const results = await Promise.allSettled([a,b]);
  assert.equal(results.every(result => result.status === 'rejected'), true);
  assert.equal(secondSent, false); assert.equal(auth.getState().currentUser, null);
});


test('the next account can save without waiting for an old pending profile request', async () => {
  const pending = deferred(); let calls = 0;
  const { auth, switchAccount } = harness({ updateCurrentUserProfile: async () => {
    calls++; if (calls === 1) return pending.promise; return { id: 2, firstName: 'Second' };
  } });
  const old = auth.getState().updateProfile({});
  await Promise.resolve(); switchAccount();
  await auth.getState().updateProfile({ firstName: 'Second' });
  assert.equal(auth.getState().currentUser.id, 2);
  pending.resolve({ id: 1 }); await assert.rejects(old);
  assert.equal(auth.getState().currentUser.id, 2);
});


test('a delayed session reload cannot overwrite newly saved profile information', async () => {
  const pending = deferred();
  const { auth } = harness({ fetchCurrentUser: () => pending.promise,
    updateCurrentUserProfile: async () => ({ id: 1, firstName: 'New name' }) });
  const reload = auth.getState().refreshSession();
  await auth.getState().updateProfile({ firstName: 'New name' });
  pending.resolve({ id: 1, firstName: 'Old name' }); await reload;
  assert.equal(auth.getState().currentUser.firstName, 'New name');
});
