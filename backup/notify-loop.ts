import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  listChanges, listPushes, readMember, sameItem, taskPushes, trackItem, trackTask,
  type Base, type ListEntry, type Member, type Push, type TaskEntry,
} from './notify-plan.ts';
import { watchCollection } from './notify-watch.ts';

// The notifier (docs/adr/0012), a worker thread of run-loop.ts. It reads Firestore and sends through FCM; it never writes
// Firestore. Logs hold counts and error codes only, never a token, a name or a title.

const DATA_DIR = process.env['DATA_DIR'] ?? '/data';
const STATE_FILE = join(DATA_DIR, 'notifier.json');
/** Raise it whenever `sig` or an entry changes: an old state then starts again from a silent baseline. */
const VERSION = 1;
const LIST_QUIET_MS = 120_000;
const TASK_QUIET_MS = 15_000;
const OLD_ASSIGNMENT_MS = 24 * 3600 * 1000;

interface State {
  version: typeof VERSION;
  households: Record<string, { items?: Base<ListEntry>; tasks?: Base<TaskEntry> }>;
}

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
const codeOf = (e: unknown) => String((e as { code?: unknown }).code ?? (e as Error).name);

function readState(): State {
  try {
    const state = JSON.parse(readFileSync(STATE_FILE, 'utf8')) as State;
    if (state.version === VERSION && state.households) return state;
  } catch {
    // No state yet, or unreadable: silent baseline.
  }
  return { version: VERSION, households: {} };
}

initializeApp({ credential: applicationDefault() });
const db = getFirestore();
const messaging = getMessaging();

const state = readState();
const since = Date.now() - OLD_ASSIGNMENT_MS;
const users = new Map<string, Record<string, unknown>>();
const households = new Map<string, { memberUids?: string[]; memberNames?: Record<string, string> }>();
const watched = new Set<string>();
/** Tokens FCM no longer knows: skipped until the next start. */
const dead = new Set<string>();

function save(): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(`${STATE_FILE}.tmp`, JSON.stringify(state));
  renameSync(`${STATE_FILE}.tmp`, STATE_FILE);
}

function members(hid: string): Map<string, Member> {
  const household = households.get(hid);
  return new Map((household?.memberUids ?? []).map((uid) => [uid, readMember(household?.memberNames?.[uid], users.get(uid))]));
}

async function send(pushes: Push[], to: Map<string, Member>): Promise<void> {
  const messages = pushes.flatMap(({ to: uid, title, body, route }) =>
    (to.get(uid)?.tokens ?? [])
      .filter((token) => !dead.has(token))
      .map((token) => ({
        token,
        notification: { title, body },
        data: { route },
        android: { priority: 'high' as const, ttl: 24 * 3600 * 1000, notification: { channelId: 'household' } },
      })),
  );
  if (!messages.length) return;
  const { successCount, responses } = await messaging.sendEach(messages);
  const codes = new Set<string>();
  responses.forEach((response, i) => {
    if (!response.error) return;
    codes.add(response.error.code);
    if (response.error.code === 'messaging/registration-token-not-registered') dead.add(messages[i]!.token);
  });
  log(`notifications: ${successCount}/${messages.length} sent${codes.size ? ` (${[...codes].join(', ')})` : ''}`);
}

function fail(e: unknown): never {
  log(`notifier listener failed: ${codeOf(e)}`);
  // Only ends this worker: run-loop.ts starts it again.
  process.exit(1);
}

function watchHousehold(hid: string): void {
  const saved = (state.households[hid] ??= {});
  const collection = (name: string) => db.collection(`households/${hid}/${name}`);
  watchCollection<ListEntry>({
    collection: collection('items'),
    base: saved.items ?? null,
    track: trackItem,
    same: sameItem,
    quietMs: LIST_QUIET_MS,
    save: (base) => {
      saved.items = base;
      save();
    },
    send: (from, to) => {
      const who = members(hid);
      return send(listPushes(listChanges(from, to), who), who);
    },
    log,
    onError: fail,
  });
  watchCollection<TaskEntry>({
    collection: collection('tasks'),
    base: saved.tasks ?? null,
    track: trackTask,
    // Both are built in the same key order by trackTask.
    same: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    quietMs: TASK_QUIET_MS,
    save: (base) => {
      saved.tasks = base;
      save();
    },
    send: (from, to) => {
      const who = members(hid);
      return send(taskPushes(from, to, who, since), who);
    },
    log,
    onError: fail,
  });
}

let listeningToHouseholds = false;
db.collection('users').onSnapshot((snapshot) => {
  users.clear();
  for (const doc of snapshot.docs) users.set(doc.id, doc.data());
  if (listeningToHouseholds) return;
  listeningToHouseholds = true;
  // After the users: the first send knows the tokens.
  db.collection('households').onSnapshot((all) => {
    for (const doc of all.docs) {
      households.set(doc.id, doc.data());
      if (watched.has(doc.id)) continue;
      watched.add(doc.id);
      watchHousehold(doc.id);
    }
    log(`notifier: watching ${watched.size} household(s)`);
  }, fail);
}, fail);
