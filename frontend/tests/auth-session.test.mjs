import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require = createRequire(import.meta.url);
function load(path, mocks = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, console, ...globals, require: (name) => mocks[name] ?? require(name) });
  return exports;
}
function deferred() { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; }
class ApiError extends Error { constructor(message, status) { super(message); this.status=status; } }
function harness(backend = {}, globals = {}, phone = {}) {
  let version = 1, token = 'refresh';
  const notices = [];
  const api = { ApiError, getAuthSessionVersion: () => version, getRefreshToken: () => token, REFRESH_TOKEN_KEY: 'azadgozar-refresh-token' };
  const noop = { getState: () => ({ reset() {} }) };
  const loadedModule = load('../src/stores/auth.ts', {
    '@/lib/api': api,
    '@/lib/account-api': { clearSession: () => { version++; token=null; }, revokeSession: async () => {}, ...backend },
    '@/lib/phone-change-api': phone,
    '@/stores/favorites': { useFavorites: noop }, '@/stores/notifications': { useNotifications: noop },
    'zustand/middleware': { persist: (initializer) => initializer },
    'sonner': { toast: { error: (...args) => notices.push(args) } },
  }, globals);
  const auth = loadedModule.useAuth;
  auth.setState({ currentUser: { id: 1, role: 'buyer' }, isAuthenticated: true });
  return { auth, notices, subscribe: loadedModule.subscribeAuthSessionChanges, getToken: () => token, version: () => version, externalTokens(value) { version++; token=value; },
    switchAccount() { version++; token='second-refresh'; auth.setState({ currentUser: { id: 2 }, isAuthenticated: true }); } };
}

test('phone change waits for profile writes and rotates its own session after the queue guard', async () => {
  const profile = deferred(), phone = deferred(), oldRead = deferred(); let sent = false, env;
  env = harness({ updateCurrentUserProfile: () => profile.promise, fetchCurrentUser: () => oldRead.promise }, {}, {
    verifyPhoneChangeCode: () => { sent = true; return phone.promise; },
    acceptPhoneChangeSession: (result, version, userId) => { assert.equal(version, env.version()); assert.equal(userId, 1); env.externalTokens('rotated-phone-session'); return result; },
  });
  const reading = env.auth.getState().refreshSession();
  const writing = env.auth.getState().updateProfile({ firstName: 'Saved' });
  const changing = env.auth.getState().confirmPhoneChange('synthetic-request', '123456');
  await new Promise(resolve => setImmediate(resolve)); assert.equal(sent, false);
  profile.resolve({ id: 1, role: 'buyer', firstName: 'Saved' }); await writing;
  await new Promise(resolve => setImmediate(resolve)); assert.equal(sent, true);
  phone.resolve({ id: 1, role: 'buyer', firstName: 'Saved', phoneNumber: '+989159876543' });
  await changing;
  oldRead.resolve({ id: 1, phoneNumber: '+989121111111' }); await reading;
  assert.equal(env.auth.getState().currentUser.phoneNumber, '+989159876543');
  assert.equal(env.auth.getState().currentUser.firstName, 'Saved');
  assert.equal(env.auth.getState().isAuthenticated, true); assert.equal(env.getToken(), 'rotated-phone-session');
});

test('a delayed phone confirmation cannot apply credentials to the next account', async () => {
  const pending = deferred(); let applied = false;
  const env = harness({}, {}, { verifyPhoneChangeCode: () => pending.promise, acceptPhoneChangeSession: () => { applied = true; } });
  const changing = env.auth.getState().confirmPhoneChange('synthetic-request', '123456');
  await new Promise(resolve => setImmediate(resolve)); env.switchAccount();
  pending.resolve({ id: 1, phoneNumber: '+989159876543' });
  await assert.rejects(changing, error => error.status === 409);
  assert.equal(applied, false); assert.equal(env.auth.getState().currentUser.id, 2);
  assert.equal(env.getToken(), 'second-refresh');
});

test('an old phone mutation finishing after a storage switch cannot discard the new identity refresh', async () => {
  const window = storageWindow(), phone = deferred(), identity = deferred();
  const env = harness({ fetchCurrentUser: () => identity.promise }, { window }, { verifyPhoneChangeCode: () => phone.promise, acceptPhoneChangeSession: () => { throw new Error('Old session must not be applied'); } });
  const stop = env.subscribe();
  const changing = env.auth.getState().confirmPhoneChange('synthetic-request', '123456');
  await new Promise(resolve => setImmediate(resolve));
  env.externalTokens('second-refresh');
  window.listeners.get('storage')({ key: 'azadgozar-refresh-token', storageArea: window.localStorage });
  assert.equal(env.auth.getState().currentUser, null);
  phone.reject(new ApiError('Old request cancelled', 409));
  await assert.rejects(changing, error => error.status === 409);
  identity.resolve({ id: 2, role: 'buyer' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(env.auth.getState().currentUser.id, 2); assert.equal(env.getToken(), 'second-refresh');
  stop();
});
test('delayed session refresh cannot restore a logged-out account', async () => {
  const pending = deferred(); const { auth } = harness({ fetchCurrentUser: () => pending.promise });
  const request = auth.getState().refreshSession(); auth.getState().logout();
  pending.resolve({ id: 1 }); await request;
  assert.equal(auth.getState().currentUser, null); assert.equal(auth.getState().isAuthenticated, false);
});

function storageWindow() {
  const listeners = new Map();
  const localStorage = {};
  return { localStorage, listeners, addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name, listener) => { if (listeners.get(name) === listener) listeners.delete(name); } };
}

test('logout in another tab clears the current private identity without restoring it', () => {
  const window = storageWindow();
  const { auth, subscribe, externalTokens } = harness({}, { window });
  const stop = subscribe(); externalTokens(null);
  window.listeners.get('storage')({ key: 'azadgozar-refresh-token', storageArea: window.localStorage });
  assert.equal(auth.getState().currentUser, null);
  assert.equal(auth.getState().isAuthenticated, false);
  stop(); assert.equal(window.listeners.size, 0);
});

test('another tab changing account clears old data before loading the server identity and preserves shared tokens', async () => {
  const window = storageWindow(), pending = deferred();
  const { auth, subscribe, externalTokens, getToken } = harness({ fetchCurrentUser: () => pending.promise }, { window });
  const stop = subscribe(); externalTokens('new-tab-token');
  window.listeners.get('storage')({ key: 'azadgozar-refresh-token', storageArea: window.localStorage });
  assert.equal(auth.getState().currentUser, null);
  assert.equal(getToken(), 'new-tab-token');
  pending.resolve({ id: 2, role: 'seller' }); await new Promise(resolve => setImmediate(resolve));
  assert.equal(auth.getState().currentUser.id, 2);
  assert.equal(auth.getState().currentUser.role, 'seller');
  assert.equal(auth.getState().isLoading, false);
  assert.equal(getToken(), 'new-tab-token'); stop();
});

test('unrelated storage and access-token rotation do not reset the account', () => {
  const window = storageWindow();
  const { auth, subscribe } = harness({}, { window });
  const stop = subscribe();
  for (const key of ['azadgozar-access-token', 'azadgozar-auth', 'comparison']) {
    window.listeners.get('storage')({ key, storageArea: window.localStorage });
    assert.equal(auth.getState().currentUser.id, 1);
  }
  window.listeners.get('storage')({ key: 'azadgozar-refresh-token', storageArea: {} });
  assert.equal(auth.getState().currentUser.id, 1); stop();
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
  assert.equal(dashboardAccess('smart-id-dashboard', { role: 'smart_id_operator' }), true);
  assert.equal(dashboardAccess('smart-id-dashboard', { role: 'buyer' }), false);
  assert.equal(dashboardAccess('smart-id', null), true);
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

test('logout clears local identity immediately and revokes the captured server session', async () => {
  const pending = deferred(), calls = [];
  const { auth, getToken } = harness({ revokeSession: (refresh) => { calls.push(refresh); return pending.promise; } });
  auth.getState().logout();
  assert.equal(auth.getState().currentUser, null);
  assert.equal(auth.getState().isAuthenticated, false);
  assert.equal(getToken(), null);
  assert.deepEqual(calls, ['refresh']);
  pending.resolve();
  await Promise.resolve();
});

test('an old logout response or error cannot clear or notify over the next account', async () => {
  const pending = deferred();
  const { auth, switchAccount, notices, getToken } = harness({ revokeSession: () => pending.promise });
  auth.getState().logout();
  switchAccount();
  pending.reject(new Error('old logout failed'));
  await Promise.resolve(); await Promise.resolve();
  assert.equal(auth.getState().currentUser.id, 2);
  assert.equal(getToken(), 'second-refresh');
  assert.equal(notices.length, 0);
});

test('server logout failure offers retry without restoring locally cleared credentials', async () => {
  let calls = 0;
  const { auth, notices, getToken } = harness({ revokeSession: async () => {
    if (++calls === 1) throw new Error('network failure');
  } });
  auth.getState().logout();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(getToken(), null);
  assert.equal(notices.length, 1);
  notices[0][1].action.onClick();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(calls, 2);
  assert.equal(auth.getState().currentUser, null);
});

test('registration completion accepts its freshly issued session', async () => {
  let state;
  state = harness({ completeSignup: async () => {
    state.externalTokens('completed-registration-refresh');
    return { user: { id: 1, firstName: 'Completed' }, sessionVersion: state.version() };
  } });
  await state.auth.getState().finishRegistration({});
  assert.equal(state.auth.getState().currentUser.firstName, 'Completed');
  assert.equal(state.getToken(), 'completed-registration-refresh');
});

test('late registration completion cannot replace a subsequent login', async () => {
  const pending = deferred();
  const { auth, switchAccount } = harness({ completeSignup: () => pending.promise });
  const result = auth.getState().finishRegistration({});
  switchAccount();
  pending.resolve({ user: { id: 1 }, sessionVersion: 1 });
  await assert.rejects(result, error => error.status === 409);
  assert.equal(auth.getState().currentUser.id, 2);
});
