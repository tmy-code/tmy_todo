import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { nextRunAt, shouldCatchUp } from './export-plan.ts';
import { exportOnce } from './firestore-export.ts';
import { updateTripArchive } from './trip-archive.ts';

// The NAS exporter (docs/adr/0004) and the start of the notifier (docs/adr/0012). Both only read Firestore, with a service
// account that cannot write it, whose key file is named by GOOGLE_APPLICATION_CREDENTIALS. Nothing secret is ever logged.

const DATA_DIR = process.env['DATA_DIR'] ?? '/data';
const KEEP = Number(process.env['KEEP'] ?? 30);
const EXPORT_AT = process.env['EXPORT_AT'] ?? '03:30';
const TIME_ZONE = process.env['TZ'] ?? 'Europe/Paris';
const RETRY_MS = 3600 * 1000;
const LAST_RUN = join(DATA_DIR, 'last-run.json');

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

async function projectId(): Promise<string | undefined> {
  const file = process.env['GOOGLE_APPLICATION_CREDENTIALS'];
  if (!file) return undefined;
  try {
    return (JSON.parse(await readFile(file, 'utf8')) as { project_id?: string }).project_id;
  } catch {
    return undefined;
  }
}

async function readLastOk(): Promise<string | null> {
  try {
    const last = JSON.parse(await readFile(LAST_RUN, 'utf8')) as { ok?: boolean; at?: string };
    return last.ok ? (last.at ?? null) : null;
  } catch {
    return null;
  }
}

async function writeLastRun(value: { ok: boolean; at: string; name?: string; error?: string }): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(LAST_RUN, JSON.stringify(value, null, 2));
}

initializeApp({ credential: applicationDefault() });
const db = getFirestore();

async function runExport(): Promise<boolean> {
  const now = new Date();
  try {
    const result = await exportOnce({ db, root: DATA_DIR, now, keep: KEEP, log, projectId: await projectId(), timeZone: TIME_ZONE });
    await updateTripArchive(DATA_DIR, result.name, TIME_ZONE, log);
    await writeLastRun({ ok: true, at: now.toISOString(), name: result.name });
    return true;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log(`export failed: ${message}`);
    await writeLastRun({ ok: false, at: now.toISOString(), error: message });
    return false;
  }
}

/** The notifications (docs/adr/0012) run in a worker: whatever happens to it, the export goes on. */
function startNotifier(): void {
  try {
    const worker = new Worker(new URL('./notify-loop.ts', import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 96 } });
    // Only the code: a message could quote data.
    worker.on('error', (e: NodeJS.ErrnoException) => log(`notifier error: ${e.code ?? e.name}`));
    worker.on('exit', (code) => {
      log(`notifier stopped (${code}), restarting in an hour`);
      setTimeout(startNotifier, RETRY_MS);
    });
  } catch (e) {
    log(`notifier could not start: ${(e as NodeJS.ErrnoException).code ?? (e as Error).name}`);
  }
}

/** Exits 0 only when a write is refused: proof that the key cannot change anything. */
async function verifyReadOnly(): Promise<void> {
  try {
    await db.doc('_probe/x').set({ probe: true });
  } catch (e) {
    const code = (e as { code?: number | string }).code;
    if (code === 7 || code === 'permission-denied' || /PERMISSION_DENIED/.test(String(e))) {
      log('write refused (PERMISSION_DENIED): the key is read-only');
      process.exit(0);
    }
    log(`write failed, but not for the expected reason: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
  log('WARNING: a write was accepted. This key is NOT read-only; replace it with a Cloud Datastore Viewer key.');
  await db.doc('_probe/x').delete().catch(() => undefined);
  process.exit(1);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  if (process.argv.includes('--verify-read-only')) return verifyReadOnly();
  if (process.argv.includes('--once')) process.exit((await runExport()) ? 0 : 1);
  startNotifier();

  // The NAS may have been off at the usual time: catch up first when the last good export is old.
  if (shouldCatchUp(await readLastOk(), new Date())) {
    log('last export is missing or old: exporting now');
    if (!(await runExport())) {
      await sleep(RETRY_MS);
      await runExport();
    }
  }
  for (;;) {
    const at = nextRunAt(new Date(), EXPORT_AT, TIME_ZONE);
    log(`next export at ${at.toISOString()}`);
    await sleep(Math.max(1000, at.getTime() - Date.now()));
    if (!(await runExport())) {
      await sleep(RETRY_MS);
      await runExport();
    }
  }
}

void main();
