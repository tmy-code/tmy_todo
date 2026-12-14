// Deploys firestore.rules and firestore.indexes.json from this checkout (npm run deploy:rules).
// The Firebase project id lives in the gitignored .firebaserc. Worktrees do not have one, so this script
// falls back to the .firebaserc of the main checkout and passes the project explicitly.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

function projectFrom(dir) {
  const file = join(dir, '.firebaserc');
  if (!existsSync(file)) return null;
  const projects = JSON.parse(readFileSync(file, 'utf8')).projects ?? {};
  const ids = Object.values(projects);
  // The "default" alias, or the only alias there is (whatever it was named in `firebase use --add`).
  return projects.default ?? (ids.length === 1 ? ids[0] : null);
}

const here = process.cwd();
const commonGitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim();
const mainCheckout = dirname(commonGitDir);
const project = projectFrom(here) ?? projectFrom(mainCheckout);

if (!project) {
  console.error(`No Firebase project found. In ${mainCheckout}, run: npx firebase-tools use --add (one alias, or one named "default").`);
  process.exit(1);
}

console.log(`Deploying Firestore rules and indexes from ${here}`);
const result = spawnSync('npx', ['firebase', 'deploy', '--project', project, '--only', 'firestore:rules,firestore:indexes'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
