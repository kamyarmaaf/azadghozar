import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/smart-vehicle-submission.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
let nextKey = 0;
vm.runInNewContext(compiled, { exports, crypto: { randomUUID: () => `synthetic-key-${++nextKey}` } });
const { VehicleCreationAttempts } = exports;
const body = { brand: 'تویوتا', model: 'کمری', year: 2024, mileage: 42000, color: '', fuel: '', transmission: '', body_type: '', notes: '' };

test('retries of unchanged form input reuse one key after transport loss', () => {
  const attempts = new VehicleCreationAttempts();
  const first = attempts.keyFor(body);
  for (let index = 0; index < 4; index++) assert.equal(attempts.keyFor({ ...body }), first);
});

test('each material field change receives a new key and never replays another payload', () => {
  const attempts = new VehicleCreationAttempts();
  const original = attempts.keyFor(body), keys = new Set([original]);
  for (const [field, value] of Object.entries({ brand: 'کیا', model: 'اسپورتیج', year: 2023, mileage: 50000, color: 'آبی', fuel: 'برقی', transmission: 'دستی', body_type: 'کوپه', notes: 'تغییر' })) {
    const changed = { ...body, [field]: value }, key = attempts.keyFor(changed);
    assert.equal(keys.has(key), false, field); keys.add(key);
    assert.equal(attempts.keyFor(changed), key);
  }
  assert.equal(attempts.keyFor(body), original);
});

test('editing A to B and reverting to A reuses A even when both responses were lost', () => {
  const attempts = new VehicleCreationAttempts(), form = { ...body };
  const a = attempts.keyFor(form);
  form.model = 'خودروی دیگر'; const b = attempts.keyFor(form);
  form.model = body.model;
  assert.equal(attempts.keyFor(form), a); assert.notEqual(a, b);
});

test('dictionary order and trimmed form whitespace do not create new retries', () => {
  const attempts = new VehicleCreationAttempts();
  const original = attempts.keyFor(body);
  const reversed = Object.fromEntries(Object.entries(body).reverse());
  assert.equal(attempts.keyFor({ ...reversed, brand: ` ${body.brand} `, notes: '  ' }), original);
});

test('confirmed success, explicit fresh form and separate accounts can create identical vehicles', () => {
  const attempts = new VehicleCreationAttempts(), original = attempts.keyFor(body);
  attempts.clear();
  assert.notEqual(attempts.keyFor(body), original);
  assert.notEqual(new VehicleCreationAttempts().keyFor(body), original);
});

test('pending attempts are bounded without evicting an uncertain old registration', () => {
  const attempts = new VehicleCreationAttempts(), original = attempts.keyFor(body);
  let bounded = false;
  for (let index = 0; index < 1000; index++) {
    try { attempts.keyFor({ ...body, model: `synthetic-${index}` }); }
    catch { bounded = true; break; }
  }
  assert.equal(bounded, true);
  assert.equal(attempts.keyFor(body), original);
  attempts.clear();
  assert.notEqual(attempts.keyFor(body), original);
});
