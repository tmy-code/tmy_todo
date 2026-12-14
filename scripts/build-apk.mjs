// Builds a debug APK (npm run build:apk): screens, cap sync, then Gradle with JDK 21 and the Android SDK.
// Finds JDK 21 and the SDK on its own when JAVA_HOME / ANDROID_HOME are not set, so any checkout or worktree works.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const win = process.platform === 'win32';

function findJdk21() {
  if (process.env.JAVA_HOME && /21/.test(process.env.JAVA_HOME)) return process.env.JAVA_HOME;
  const roots = win
    ? ['C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Java', 'C:\\Program Files\\Microsoft']
    : ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines'];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    const match = readdirSync(root).filter((name) => /(^|[^0-9])21([^0-9]|$)/.test(name)).sort().pop();
    if (match) return win ? join(root, match) : join(root, match, process.platform === 'darwin' ? 'Contents/Home' : '');
  }
  return null;
}

function findSdk() {
  if (process.env.ANDROID_HOME && existsSync(process.env.ANDROID_HOME)) return process.env.ANDROID_HOME;
  const guess = win ? join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk') : join(process.env.HOME ?? '', 'Android', 'Sdk');
  return existsSync(guess) ? guess : null;
}

const javaHome = findJdk21();
const androidHome = findSdk();
if (!javaHome) { console.error('JDK 21 not found: install it or set JAVA_HOME (Android Studio\'s bundled Java is too new).'); process.exit(1); }
if (!androidHome) { console.error('Android SDK not found: set ANDROID_HOME.'); process.exit(1); }

const env = { ...process.env, JAVA_HOME: javaHome, ANDROID_HOME: androidHome };
env.PATH = `${join(javaHome, 'bin')}${win ? ';' : ':'}${env.PATH}`;

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', env, cwd, shell: win });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

console.log(`JAVA_HOME=${javaHome}\nANDROID_HOME=${androidHome}`);
run('npm', ['run', 'build:android'], process.cwd());
const androidDir = join(process.cwd(), 'android');
run(join(androidDir, win ? 'gradlew.bat' : 'gradlew'), ['assembleDebug'], androidDir);
console.log(`APK: ${join('android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')}`);
