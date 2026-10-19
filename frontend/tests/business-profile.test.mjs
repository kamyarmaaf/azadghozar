import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function load(file, mocks = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/' + file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, require: name => mocks[name] });
  return exports;
}
const helper = load('business-profile-form.ts', { '@/lib/auth-input': load('auth-input.ts') });
test('agency correction sends company/import documents and never gallery-only fields', () => {
  const form = { name: ' New ', phone: '۰۲۱۸۸۷۷۶۶۵۵', postal_code: '۱۲۳۴۵۶۷۸۹۰', license_number: 'Never send',
    import_license_number: 'IMP1', represented_brands: 'Toyota، BMW, Toyota', import_license_expires_at: '' };
  const payload = helper.businessFormPayload(form, 'agency');
  assert.equal(payload.name, 'New'); assert.equal(payload.phone, '02188776655');
  assert.equal(payload.postal_code, '1234567890'); assert.equal('license_number' in payload, false);
  assert.equal(payload.import_license_number, 'IMP1');
  assert.deepEqual(Array.from(payload.represented_brands), ['Toyota', 'BMW']);
  assert.equal(payload.import_license_expires_at, null);
});
test('gallery correction keeps its license fields and omits all import fields', () => {
  const profile = { kind: 'gallery', name: 'Gallery', license_number: 'L1', license_issuer: 'Guild', import_license_number: 'Never send' };
  const form = helper.businessToForm(profile);
  const payload = helper.businessFormPayload(form, profile.kind);
  assert.equal(payload.license_number, 'L1'); assert.equal(payload.license_issuer, 'Guild');
  assert.equal('import_license_number' in payload, false);
  assert.equal('represented_brands' in payload, false);
  assert.equal(payload.description, '');
});


test('saving one business field cannot overwrite untouched values from another form', () => {
  const profile = { kind: 'gallery', name: 'Original', phone: '02188776655', description: 'Original description' };
  const original = helper.businessToForm(profile);
  const draft = { ...original, description: 'New description' };
  const payload = helper.businessFormPayload(draft, profile.kind, original);
  assert.deepEqual(Object.keys(payload), ['description']);
  assert.equal(payload.description, 'New description');
});
