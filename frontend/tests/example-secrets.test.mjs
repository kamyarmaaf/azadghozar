import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { checkRepository, formatFindings, inspectEnvExample, isEnvironmentExample } from '../scripts/check-example-secrets.mjs';

test('environment examples reject literal provider credentials without returning their values', () => {
  const secret = 'synthetic-test-value-never-a-real-key';
  const findings = inspectEnvExample(`SMSIR_API_KEY=${secret}\nAI_SUPPORT_API_KEY="${secret}"\nAWS_SECRET_ACCESS_KEY='${secret}'`, '.env.dev.example');
  assert.deepEqual(findings.map(item => item.variable), ['SMSIR_API_KEY', 'AI_SUPPORT_API_KEY', 'AWS_SECRET_ACCESS_KEY']);
  assert.equal(findings[0].line, 1);
  assert.equal(JSON.stringify(findings).includes(secret), false);
  assert.equal(formatFindings(findings).includes(secret), false);
});

test('blank assignments, quoted blanks and explicit placeholders are allowed', () => {
  for (const value of ['', '""', "''", 'change-me', 'replace_me', 'your-smsir-api-key', '<SMSIR_API_KEY>', '${SMSIR_API_KEY}', '$SMSIR_API_KEY', '%SMSIR_API_KEY%']) {
    assert.deepEqual(inspectEnvExample(`SMSIR_API_KEY=${value}`, '.env.dev.example'), []);
  }
});

test('commented credentials and export assignments cannot bypass the check', () => {
  const findings = inspectEnvExample('# SMSIR_API_KEY=synthetic-test-key\r\n  ## export AI_SUPPORT_API_KEY = "synthetic-test-key" # explanation\r\nexport PAYMENT_API_TOKEN=synthetic-test-token', '.env.prod.example');
  assert.deepEqual(findings.map(item => item.line), [1, 2, 3]);
});

test('inline comments do not turn a real key into a placeholder', () => {
  assert.equal(inspectEnvExample('SMSIR_API_KEY=synthetic-test-key # change-me', '.env.dev.example').length, 1);
  assert.deepEqual(inspectEnvExample('SMSIR_API_KEY="" # configure locally', '.env.dev.example'), []);
  assert.deepEqual(inspectEnvExample('SMSIR_API_KEY=change-me # configure locally', '.env.dev.example'), []);
  assert.equal(inspectEnvExample('SMSIR_API_KEY="synthetic#value"', '.env.dev.example').length, 1);
});

test('secret fallbacks and embedded placeholder words are rejected', () => {
  for (const value of ['${SMSIR_API_KEY:-synthetic-test-key}', 'synthetic-change-me-test-key', 'yourActualKey123', '"synthetic-unclosed-key']) {
    assert.equal(inspectEnvExample(`SMSIR_API_KEY=${value}`, '.env.dev.example').length, 1);
  }
});

test('private keys are rejected and noncredential configuration remains allowed', () => {
  assert.equal(inspectEnvExample('SERVICE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nsynthetic\n-----END PRIVATE KEY-----"', '.env.dev.example').length, 1);
  assert.deepEqual(inspectEnvExample('SMSIR_TEMPLATE_ID=123456\nSMSIR_CODE_PARAMETER=CODE\nOTP_CONSOLE_MODE=1\nSERVICE_URL=https://example.invalid', '.env.dev.example'), []);
});

test('only environment templates are inspected, not ignored runtime credentials', () => {
  for (const path of ['.env.dev.example', 'backend/.env.hosting.example', 'new/.env.sample', 'new\\.env.local.template']) assert.equal(isEnvironmentExample(path), true);
  for (const path of ['.env', '.env.dev', '.env.prod', 'backend/.env', 'secrets.json', 'README.md']) assert.equal(isEnvironmentExample(path), false);
});

test('repository environment examples pass the provider credential check', () => {
  const result = checkRepository(fileURLToPath(new URL('../../', import.meta.url)));
  assert.ok(result.filesChecked > 0);
  assert.equal(result.findings.length, 0, formatFindings(result.findings));
});

test('source exports without Git still check examples and leave runtime credentials private', () => {
  const tempRoot = resolve(tmpdir());
  const root = mkdtempSync(join(tempRoot, 'karvo-example-secrets-'));
  try {
    mkdirSync(join(root, 'source'));
    mkdirSync(join(root, 'node_modules'));
    writeFileSync(join(root, 'source', '.env.local.example'), 'SMSIR_API_KEY=synthetic-test-key');
    writeFileSync(join(root, '.env.dev'), 'SMSIR_API_KEY=synthetic-local-key');
    writeFileSync(join(root, 'node_modules', '.env.example'), 'SMSIR_API_KEY=synthetic-dependency-key');
    const result = checkRepository(root);
    assert.equal(result.filesChecked, 1);
    assert.deepEqual(result.findings, [{ file: 'source/.env.local.example', line: 1, variable: 'SMSIR_API_KEY' }]);
    writeFileSync(join(root, 'source', '.env.local.example'), 'SMSIR_API_KEY=');
    assert.deepEqual(checkRepository(root).findings, []);
  } finally {
    assert.equal(dirname(resolve(root)), tempRoot);
    assert.ok(basename(root).startsWith('karvo-example-secrets-'));
    rmSync(root, { recursive: true, force: true });
  }
});
