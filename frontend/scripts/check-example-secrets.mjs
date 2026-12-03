import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// This deliberately reports variable names and locations, never values.
const PROVIDER_CREDENTIAL = /(?:^|_)(?:API_KEY|API_TOKEN|ACCESS_TOKEN|REFRESH_TOKEN|AUTH_TOKEN|CLIENT_SECRET|PRIVATE_KEY|SECRET_ACCESS_KEY)$/i;
const PLACEHOLDER = /^(?:<[^<>\r\n]+>|\$\{[A-Za-z_][A-Za-z0-9_]*\}|\$[A-Za-z_][A-Za-z0-9_]*|%[A-Za-z_][A-Za-z0-9_]*%|(?:change|replace)[-_ ]me|your(?:[-_][a-z0-9]+)+)$/i;

export function isEnvironmentExample(path) {
  return /(?:^|\/)\.env(?:\.[^/]+)*\.(?:example|sample|template)$/i.test(path.replaceAll('\\', '/'));
}

function assignmentValue(raw) {
  const value = raw.trim();
  if (value.startsWith('"') || value.startsWith("'")) {
    const quoted = value.match(/^(["'])(.*?)\1(?:\s+#.*)?$/);
    return quoted ? quoted[2].trim() : value;
  }
  return value.replace(/\s+#.*$/, '').trim();
}

export function inspectEnvExample(source, file) {
  const findings = [];
  source.split(/\r?\n/).forEach((line, index) => {
    // Commenting out an assigned key still exposes it in source control.
    const assignment = line.match(/^\s*(?:#+\s*)?(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!assignment || !PROVIDER_CREDENTIAL.test(assignment[1])) return;
    const value = assignmentValue(assignment[2]);
    if (value && !PLACEHOLDER.test(value)) {
      findings.push({ file, line: index + 1, variable: assignment[1] });
    }
  });
  return findings;
}

export function checkRepository(root) {
  // Exported source bundles have no .git directory; they still need to build.
  const paths = existsSync(resolve(root, '.git'))
    ? execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }).split('\0').filter(isEnvironmentExample)
    : findExportedExamples(root);
  const findings = [];
  let filesChecked = 0;
  for (const file of new Set(paths)) {
    let source;
    try { source = readFileSync(resolve(root, file), 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT') continue; // A tracked example may be deleted locally.
      throw error;
    }
    findings.push(...inspectEnvExample(source, file));
    filesChecked += 1;
  }
  return { filesChecked, findings };
}

function findExportedExamples(root, directory = '') {
  const paths = [];
  for (const entry of readdirSync(resolve(root, directory), { withFileTypes: true })) {
    const path = directory ? `${directory}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!/^(?:node_modules|\.git|\.next.*|\.venv|venv|__pycache__|artifacts|media|private-media|dist|out|\.cache)$/.test(entry.name)) {
        paths.push(...findExportedExamples(root, path));
      }
    } else if (entry.isFile() && isEnvironmentExample(path)) paths.push(path);
  }
  return paths;
}

export function formatFindings(findings) {
  return findings.map(({ file, line, variable }) => `${file}:${line}: ${variable} must be empty or an explicit placeholder.`).join('\n');
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  try {
    const frontendRoot = resolve(dirname(scriptPath), '..');
    const parent = resolve(frontendRoot, '..');
    const root = existsSync(resolve(parent, '.git')) || existsSync(resolve(parent, '.env.dev.example')) ? parent : frontendRoot;
    const { filesChecked, findings } = checkRepository(root);
    if (findings.length) {
      console.error(formatFindings(findings));
      console.error('Keep provider credentials in ignored local environment files. Values are intentionally omitted.');
      process.exitCode = 1;
    } else {
      console.log(`PASS: ${filesChecked} environment examples contain no literal provider credentials.`);
    }
  } catch {
    console.error('Unable to check environment examples. Verify access to the source files and Git when present.');
    process.exitCode = 1;
  }
}
