import type { CollectionReference, DocumentReference, Firestore } from 'firebase-admin/firestore';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { exportName, exportsToPrune, photoFileName, photosToFetch, toJson, unreferencedPhotos } from './export-plan.ts';

export interface ExportOptions {
  db: Firestore;
  /** The NAS folder (`/data`): exports go in `exports/`, photo files in `photos/`. */
  root: string;
  now: Date;
  keep: number;
  log: (line: string) => void;
  projectId?: string;
  timeZone?: string;
}

export interface ExportResult {
  name: string;
  docs: number;
  photosFetched: number;
}

interface ItemRef {
  id: string;
  photoVersion: number;
}

const EXTENSIONS: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };

async function listFiles(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true, recursive: true });
    return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  } catch {
    return [];
  }
}

/** Decodes a `data:image/webp;base64,...` text into its bytes and file extension. */
function decodeDataUri(uri: string): { bytes: Buffer; ext: string } | null {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(uri);
  if (!match) return null;
  return { bytes: Buffer.from(match[2]!, 'base64'), ext: EXTENSIONS[match[1]!] ?? 'bin' };
}

/**
 * Reads the whole database (read-only) and writes it as JSON under `exports/<date>/`, with the photos decoded as files in
 * `photos/`. Every collection found is exported as it is, so new collections need no code change.
 */
export async function exportOnce(opts: ExportOptions): Promise<ExportResult> {
  const { db, root, now, keep, log } = opts;
  const name = exportName(now, opts.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const exportsDir = join(root, 'exports');
  const tmp = join(exportsDir, `.tmp-${name}`);
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });

  const counts: Record<string, number> = {};
  let docs = 0;
  let photosFetched = 0;
  // The items of each household, read before its photos collection.
  const itemsByParent = new Map<string, ItemRef[]>();

  async function write(relative: string, value: unknown): Promise<void> {
    const file = join(tmp, relative);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(value, null, 2));
  }

  async function exportPhotos(collection: CollectionReference, parent: string): Promise<void> {
    const hid = parent.split('/').pop() ?? '';
    const items = itemsByParent.get(parent) ?? [];
    const existing = new Set((await listFiles(join(root, 'photos', hid))).map((f) => `photos/${hid}/${f.split(/[\\/]/).pop()}`));
    const wanted = photosToFetch(items, hid, existing);
    for (const { itemId, version } of wanted) {
      const snap = await collection.doc(itemId).get();
      const data = snap.data() as { data?: string; version?: number } | undefined;
      const decoded = data?.data ? decodeDataUri(data.data) : null;
      if (!decoded) {
        log(`photo of item ${itemId}: no usable image, skipped`);
        continue;
      }
      if (data?.version !== version) log(`photo of item ${itemId}: stored version ${String(data?.version)}, item says ${version}`);
      const file = join(root, 'photos', photoFileName(hid, itemId, version, decoded.ext).slice('photos/'.length));
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, decoded.bytes);
      photosFetched++;
    }
    const files = (await listFiles(join(root, 'photos', hid))).map((f) => f.split(/[\\/]/).pop() ?? '');
    const entries = items
      .filter((i) => i.photoVersion > 0)
      .map((i) => ({ id: i.id, data: { version: i.photoVersion, file: files.find((f) => f.startsWith(`${i.id}-v${i.photoVersion}.`)) ?? null } }));
    counts[collection.path] = entries.length;
    await write(`${collection.path}.json`, entries);
  }

  async function exportCollection(collection: CollectionReference): Promise<void> {
    const parent = dirname(collection.path).replace(/\\/g, '/');
    if (collection.id === 'photos' && parent !== '.') {
      await exportPhotos(collection, parent);
      return;
    }
    const snapshot = await collection.get();
    const out = snapshot.docs.map((d) => {
      let data = d.data();
      // The phones' notification tokens (ADR 0012) are not part of the copy.
      if (collection.path === 'users') {
        const { pushTokens: _, ...rest } = data;
        data = rest;
      }
      return { id: d.id, data: toJson(data) };
    });
    counts[collection.path] = out.length;
    docs += out.length;
    if (collection.id === 'items') {
      itemsByParent.set(parent, snapshot.docs.map((d) => ({ id: d.id, photoVersion: Number((d.data() as { photoVersion?: number }).photoVersion ?? 0) })));
    }
    await write(`${collection.path}.json`, out);
    for (const doc of snapshot.docs) await exportChildren(doc.ref);
  }

  async function exportChildren(ref: DocumentReference): Promise<void> {
    const children = await ref.listCollections();
    // Photos last: they depend on the items of the same household.
    children.sort((a, b) => Number(a.id === 'photos') - Number(b.id === 'photos'));
    for (const child of children) await exportCollection(child);
  }

  for (const collection of await db.listCollections()) await exportCollection(collection);

  await write('manifest.json', { exportedAt: now.toISOString(), projectId: opts.projectId ?? null, counts });
  const finalDir = join(exportsDir, name);
  await rm(finalDir, { recursive: true, force: true });
  await rename(tmp, finalDir);
  await writeFile(join(exportsDir, 'latest.txt'), `${name}\n`);

  // Old exports, then the photo files nothing refers to any more.
  for (const old of exportsToPrune(await readdir(exportsDir), keep)) await rm(join(exportsDir, old), { recursive: true, force: true });
  const kept = (await readdir(exportsDir)).filter((n) => /^\d{4}-\d{2}-\d{2}_\d{4}$/.test(n));
  const keptItemSets: { hid: string; id: string; photoVersion: number }[][] = [];
  for (const exportDir of kept) {
    const hids = await readdir(join(exportsDir, exportDir, 'households'), { withFileTypes: true }).catch(() => []);
    for (const entry of hids.filter((e) => e.isDirectory())) {
      const raw = await readFile(join(exportsDir, exportDir, 'households', entry.name, 'items.json'), 'utf8').catch(() => '[]');
      const list = JSON.parse(raw) as { id: string; data: { photoVersion?: number } }[];
      keptItemSets.push(list.map((i) => ({ hid: entry.name, id: i.id, photoVersion: Number(i.data.photoVersion ?? 0) })));
    }
  }
  const photoFiles = (await listFiles(join(root, 'photos'))).map((f) => `photos/${f.slice(join(root, 'photos').length + 1).replace(/\\/g, '/')}`);
  for (const stale of unreferencedPhotos(keptItemSets, photoFiles)) await rm(join(root, stale), { force: true });

  log(`export ${name}: ${docs} documents, ${photosFetched} new photos`);
  return { name, docs, photosFetched };
}
