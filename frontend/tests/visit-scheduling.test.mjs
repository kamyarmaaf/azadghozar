import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/visit-scheduling.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleUrl = 'data:text/javascript,' + encodeURIComponent(compiled);

test('visit time and Tehran calendar date stay consistent across device time zones', () => {
  for (const zone of ['UTC', 'America/Los_Angeles', 'Asia/Tehran']) {
    const script = 'import { tehranClock, visitSlotISO } from ' + JSON.stringify(moduleUrl) + ';' +
      'console.log(JSON.stringify({ clock: tehranClock(new Date("2026-10-17T20:45:00Z")), slot: visitSlotISO(2026, 10, 18, 9) }));';
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TZ: zone }, encoding: 'utf8',
    });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), {
      clock: { gy: 2026, gm: 10, gd: 18, hour: 0 },
      slot: '2026-10-18T05:30:00.000Z',
    }, zone);
  }
});
