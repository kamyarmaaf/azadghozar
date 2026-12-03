import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/listing-video.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function harness({ createThrows = false, urlThrows = false, srcThrows = false, cleanupThrows = false } = {}) {
  const players = [], created = [], revoked = [], timers = new Map();
  let nextTimer = 0;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, DOMException,
    setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
    URL: {
      createObjectURL(file) { if (urlThrows) throw new Error('URL unavailable'); const url = `blob:test-${created.length}`; created.push({ url, file }); return url; },
      revokeObjectURL(url) { revoked.push(url); },
    },
    document: { createElement(tag) {
      assert.equal(tag, 'video');
      if (createThrows) throw new Error('DOM unavailable');
      const player = { duration: 12.5, videoWidth: 640, videoHeight: 360, readyState: 1,
        load() { this.loadCalls = (this.loadCalls || 0) + 1; },
        pause() { if (cleanupThrows) throw new Error('Cleanup unavailable'); },
        removeAttribute(name) { assert.equal(name, 'src'); this.sourceRemoved = true; },
      };
      if (srcThrows) Object.defineProperty(player, 'src', { set() { throw new Error('Source unavailable'); } });
      players.push(player);
      return player;
    } },
  });
  return { ...exports, players, created, revoked, timers, expire() { for (const callback of [...timers.values()]) callback(); } };
}
const file = (values = {}) => ({ type: 'video/mp4', size: 1024, name: 'synthetic.mp4', ...values });
function released(env) {
  assert.equal(env.timers.size, 0);
  assert.deepEqual(env.revoked, env.created.map(item => item.url));
  for (const player of env.players) {
    assert.equal(player.onloadedmetadata, null);
    assert.equal(player.onloadeddata, null);
    assert.equal(player.onerror, null);
    assert.equal(player.onabort, null);
  }
}

test('video metadata alone does not approve an undecodable stream; the first frame does', async () => {
  const env = harness();
  let finished = false;
  const pending = env.validateListingVideo(file()).then(result => { finished = true; return result; });
  const player = env.players[0];
  player.onloadedmetadata();
  await Promise.resolve();
  assert.equal(finished, false);
  player.readyState = 2;
  player.onloadeddata();
  assert.deepEqual({ ...await pending }, { duration: 12.5, width: 640, height: 360 });
  assert.equal(player.sourceRemoved, true);
  released(env);
});

test('corrupt or unsupported media errors settle immediately and release the probe', async () => {
  const env = harness();
  const pending = env.validateListingVideo(file());
  const lateData = env.players[0].onloadeddata;
  env.players[0].onerror();
  await assert.rejects(pending, /مرورگر امکان پخش/);
  lateData(); // A queued browser event cannot settle the request twice.
  released(env);
});

test('no browser event or metadata without a frame always reaches the deadline', async () => {
  for (const metadataOnly of [false, true]) {
    const env = harness();
    const pending = env.validateListingVideo(file());
    if (metadataOnly) env.players[0].onloadedmetadata();
    env.expire();
    await assert.rejects(pending, /بیش از حد طول کشید/);
    released(env);
  }
});

test('cancelling an active probe rejects with AbortError and releases all resources', async () => {
  const env = harness(), controller = new AbortController();
  const pending = env.validateListingVideo(file(), { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, error => error.name === 'AbortError');
  released(env);
});

test('an already cancelled request never opens a file', async () => {
  const env = harness(), controller = new AbortController();
  controller.abort();
  await assert.rejects(env.validateListingVideo(file(), { signal: controller.signal }), error => error.name === 'AbortError');
  assert.equal(env.players.length, 0);
  released(env);
});

test('empty, oversized and disallowed file types fail before allocating browser resources', async () => {
  const env = harness();
  for (const invalid of [file({ size: 0 }), file({ size: env.MAX_LISTING_VIDEO_BYTES + 1 }), file({ type: 'video/avi' }), file({ type: '' }), file({ type: 'text/plain' })]) {
    await assert.rejects(env.validateListingVideo(invalid));
  }
  assert.equal(env.players.length, 0);
  released(env);
});

test('MP4, WebM and MOV support the exact 200 MB boundary when decodable', async () => {
  for (const type of ['video/mp4', 'video/webm', 'video/quicktime']) {
    const env = harness();
    const pending = env.validateListingVideo(file({ type, size: env.MAX_LISTING_VIDEO_BYTES }));
    env.players[0].readyState = 2;
    env.players[0].onloadedmetadata();
    assert.equal((await pending).duration, 12.5);
    released(env);
  }
});

test('invalid duration or dimensions cannot leave a probe processing', async () => {
  for (const values of [{ duration: NaN }, { duration: Infinity }, { duration: 0 }, { duration: -1 }, { videoWidth: 0 }, { videoHeight: NaN }]) {
    const env = harness();
    const pending = env.validateListingVideo(file());
    Object.assign(env.players[0], values);
    env.players[0].onloadedmetadata();
    await assert.rejects(pending, /ویدیو خراب است/);
    released(env);
  }
});

test('synchronous browser failures settle and clean up any URL already allocated', async () => {
  for (const values of [{ createThrows: true }, { urlThrows: true }, { srcThrows: true }]) {
    const env = harness(values);
    await assert.rejects(env.validateListingVideo(file()), /خواندن ویدیو انجام نشد/);
    released(env);
  }
});

test('native abort and cleanup errors still settle the pending validation', async () => {
  const env = harness({ cleanupThrows: true });
  const pending = env.validateListingVideo(file());
  env.players[0].onabort();
  await assert.rejects(pending, /خواندن ویدیو متوقف شد/);
  released(env);
});
