import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..');
const release = '2026-11-25-speed';
const output = join(root, 'artifacts', 'hosting'); mkdirSync(output, { recursive: true });
const stage = join(output, 'stage-'+Date.now()), bundle = join(stage, 'azadgozar-update-20261125'), payload = join(bundle, 'payload');
mkdirSync(payload, { recursive: true });
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(item => {
    const path = join(directory, item.name);
    if (lstatSync(path).isSymbolicLink()) throw new Error('Symlinks are forbidden in payload: '+path);
    return item.isDirectory() ? (['__pycache__', '.pytest_cache', '.mypy_cache', 'node_modules'].includes(item.name) ? [] : files(path)) : [path];
  });
}
function copy(source, destination) { mkdirSync(dirname(destination), { recursive: true }); copyFileSync(source, destination); }
for (const area of ['apps', 'config']) {
  for (const source of files(join(root, 'backend', area))) {
    if (!source.endsWith('.py') || /settings_(hosting_)?test\.py$/.test(source) || /[/\\]tests([/\\]|\.py$)/.test(source)) continue;
    copy(source, join(payload, relative(join(root, 'backend'), source)));
  }
}
for (const area of ['templates/frontend', 'static/frontend', 'frontend_public']) {
  cpSync(join(root, 'backend', area), join(payload, area), { recursive: true });
}
copy(join(root, 'backend/manage.py'), join(payload, 'manage.py'));
for (const name of ['requirements.txt', 'passenger_wsgi.py', 'hosting_env.py', 'hosting_runner.py']) copy(join(here, name), join(payload, name));
for (const name of ['install.py', 'hosting_env.py', 'README-FA.md']) copy(join(here, name), join(bundle, name));
const manifest = { release, built_at: new Date().toISOString(), target: 'Passenger Python 3.12 / SQLite / no Redis or Celery', files: {} };
for (const source of files(payload).sort()) {
  const path = relative(payload, source).replaceAll('\\', '/');
  if (/(^|\/)(\.env[^/]*|\.htaccess|db\.sqlite3|private-media|tests|artifacts|backups)(\/|$)/.test(path) || path.startsWith('media/')) throw new Error('Forbidden payload path: '+path);
  manifest.files[path] = createHash('sha256').update(readFileSync(source)).digest('hex');
}
writeFileSync(join(bundle, 'manifest.json'), JSON.stringify(manifest, null, 2));
const zip = join(output, 'azadgozar-hosting-speed-2026-11-25.zip');
const archive = spawnSync('tar', ['-a', '-cf', zip, '-C', stage, 'azadgozar-update-20261125'], { stdio: 'inherit' });
if (archive.status !== 0) throw new Error('Creating ZIP failed.');
writeFileSync(zip+'.sha256', createHash('sha256').update(readFileSync(zip)).digest('hex')+'  '+relative(output, zip)+'\n');
writeFileSync(join(output, 'latest-package.json'), JSON.stringify({ zip, bundle, files: Object.keys(manifest.files).length, bytes: statSync(zip).size }, null, 2));
console.log(JSON.stringify({ zip, bundle, files: Object.keys(manifest.files).length, bytes: statSync(zip).size }));
