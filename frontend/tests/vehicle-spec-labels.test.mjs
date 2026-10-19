import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const exports = {};
const source = readFileSync(new URL('../src/lib/listing-api.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(code, { exports, require: () => ({}) });
test('vehicle details and comparisons use Persian labels without changing API enum values', () => {
  assert.equal(exports.vehicleSpecLabel('transmission', 'automatic', 'Automatic'), 'اتوماتیک');
  assert.equal(exports.vehicleSpecLabel('fuel_type', 'gasoline', 'Gasoline'), 'بنزینی');
  assert.equal(exports.vehicleSpecLabel('drivetrain', 'fwd', 'Front-wheel drive'), 'جلو');
  assert.equal(exports.vehicleSpecLabel('transmission', 'future', 'Server label'), 'Server label');
});
