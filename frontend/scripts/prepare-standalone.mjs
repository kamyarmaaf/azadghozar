import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const buildDirectory = process.env.NEXT_DIST_DIR || '.next';
const standaloneDirectory = join(buildDirectory, 'standalone');

if (!existsSync(standaloneDirectory)) {
  throw new Error('Next.js standalone output was not created.');
}

mkdirSync(join(standaloneDirectory, buildDirectory), { recursive: true });
cpSync(join(buildDirectory, 'static'), join(standaloneDirectory, buildDirectory, 'static'), {
  recursive: true,
});
cpSync('public', join(standaloneDirectory, 'public'), { recursive: true });
