import { cpSync, existsSync, mkdirSync, rmSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';

const frontendRoot = process.cwd();
const explicitDjangoRoot = process.env.DJANGO_PROJECT_ROOT
  ? resolve(process.env.DJANGO_PROJECT_ROOT)
  : null;
const djangoCandidates = explicitDjangoRoot
  ? [explicitDjangoRoot]
  : [
      resolve(frontendRoot, '..', 'backend'),
      resolve(frontendRoot, '..'),
    ];
const djangoRoot = djangoCandidates.find((candidate) =>
  existsSync(join(candidate, 'manage.py'))
);

if (!djangoRoot) {
  throw new Error(
    `Django project was not found. Checked: ${djangoCandidates.join(', ')}. `
    + 'Set DJANGO_PROJECT_ROOT to the folder containing manage.py.',
  );
}

const nextCli = join(frontendRoot, 'node_modules', 'next', 'dist', 'bin', 'next');
if (!process.argv.includes('--copy-only')) {
  const build = spawnSync(process.execPath, [nextCli, 'build', ...(process.argv.includes('--webpack') ? ['--webpack'] : [])], {
    cwd: frontendRoot,
    env: {
      ...process.env,
      NEXT_BUILD_TARGET: 'django',
      NEXT_PUBLIC_API_BASE_URL: '/api/v1',
    },
    stdio: 'inherit',
  });

  if (build.status !== 0) process.exit(build.status || 1);
}

// Next's static export uses a custom distDir as the export destination,
// rather than `out`. Never copy a stale default export after an isolated build.
const requestedOutput = process.env.NEXT_DIST_DIR;
const outputRoot = resolve(frontendRoot, requestedOutput && requestedOutput !== '.next' ? requestedOutput : 'out');
const templateRoot = join(djangoRoot, 'templates', 'frontend');
const staticRoot = join(djangoRoot, 'static', 'frontend');
const publicRoot = join(djangoRoot, 'frontend_public');

if (!existsSync(join(outputRoot, 'index.html')) || !existsSync(join(outputRoot, '_next'))) {
  throw new Error(`The completed static export was not found in ${outputRoot}`);
}
const resolvedDjangoRoot = realpathSync(djangoRoot);
for (const target of [templateRoot, staticRoot, publicRoot]) {
  let ancestor = target;
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  const resolvedTarget = resolve(realpathSync(ancestor), relative(ancestor, target));
  const within = relative(resolvedDjangoRoot, resolvedTarget);
  if (!within || within === '..' || within.startsWith('..' + sep) || isAbsolute(within)) {
    throw new Error(`Refusing to replace a generated directory outside Django: ${target}`);
  }
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
}

cpSync(join(outputRoot, 'index.html'), join(templateRoot, 'index.html'));
cpSync(join(outputRoot, '_next'), join(staticRoot, '_next'), { recursive: true });
cpSync(join(frontendRoot, 'public'), publicRoot, { recursive: true });

console.log(`Django frontend bundle copied from ${outputRoot} to ${djangoRoot}`);
