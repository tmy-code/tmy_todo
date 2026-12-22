import type { Firestore } from 'firebase-admin/firestore';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exportOnce } from './firestore-export.ts';

// A tiny in-memory stand-in for the parts of Firestore the exporter reads.
type Tree = { [id: string]: { data: Record<string, unknown>; collections?: { [id: string]: Tree } } };

function fakeCollection(path: string, tree: Tree): unknown {
  const id = path.split('/').pop()!;
  return {
    id,
    path,
    get: async () => ({ docs: Object.entries(tree).map(([docId, d]) => ({ id: docId, data: () => d.data, ref: fakeDoc(`${path}/${docId}`, d.collections ?? {}) })) }),
    doc: (docId: string) => ({ get: async () => ({ data: () => tree[docId]?.data }) }),
  };
}

function fakeDoc(path: string, collections: { [id: string]: Tree }): unknown {
  return { path, listCollections: async () => Object.entries(collections).map(([id, tree]) => fakeCollection(`${path}/${id}`, tree)) };
}

function fakeDb(root: { [id: string]: Tree }): Firestore {
  return { listCollections: async () => Object.entries(root).map(([id, tree]) => fakeCollection(id, tree)) } as unknown as Firestore;
}

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const PIXEL = `data:image/webp;base64,${Buffer.from('fake-image').toString('base64')}`;

const db = fakeDb({
  users: { u1: { data: { householdId: 'h1', notify: { tasks: false }, pushTokens: ['fake-token'] } } },
  households: {
    h1: {
      data: { name: 'Foyer', memberUids: ['u1'] },
      collections: {
        items: { i1: { data: { name: 'Lait', photoVersion: 2 } }, i2: { data: { name: 'Pain', photoVersion: 0 } } },
        photos: { i1: { data: { version: 2, data: PIXEL } } },
        shops: { s1: { data: { name: 'Leclerc' } } },
      },
    },
  },
});

describe('exportOnce', () => {
  it('writes every collection as JSON, the photos as files, and the manifest', async () => {
    const root = await mkdtemp(join(tmpdir(), 'todo-export-'));
    dirs.push(root);
    const result = await exportOnce({ db, root, now: new Date('2026-01-10T02:30:00Z'), keep: 30, log: () => undefined, timeZone: 'Europe/Paris', projectId: 'demo' });
    expect(result).toEqual({ name: '2026-01-10_0330', docs: 5, photosFetched: 1 });
    const base = join(root, 'exports', '2026-01-10_0330');
    expect(JSON.parse(await readFile(join(base, 'households', 'h1', 'items.json'), 'utf8'))).toHaveLength(2);
    expect(JSON.parse(await readFile(join(base, 'users.json'), 'utf8'))).toEqual([{ id: 'u1', data: { householdId: 'h1', notify: { tasks: false } } }]);
    const photos = JSON.parse(await readFile(join(base, 'households', 'h1', 'photos.json'), 'utf8'));
    expect(photos).toEqual([{ id: 'i1', data: { version: 2, file: 'i1-v2.webp' } }]);
    expect(await readFile(join(root, 'photos', 'h1', 'i1-v2.webp'), 'utf8')).toBe('fake-image');
    expect(JSON.parse(await readFile(join(base, 'manifest.json'), 'utf8')).projectId).toBe('demo');
    expect((await readFile(join(root, 'exports', 'latest.txt'), 'utf8')).trim()).toBe('2026-01-10_0330');
  });

  it('does not fetch a photo twice, and keeps only the newest exports', async () => {
    const root = await mkdtemp(join(tmpdir(), 'todo-export-'));
    dirs.push(root);
    const log = () => undefined;
    await exportOnce({ db, root, now: new Date('2026-01-10T02:30:00Z'), keep: 2, log, timeZone: 'Europe/Paris' });
    const second = await exportOnce({ db, root, now: new Date('2026-01-11T02:30:00Z'), keep: 2, log, timeZone: 'Europe/Paris' });
    expect(second.photosFetched).toBe(0);
    await exportOnce({ db, root, now: new Date('2026-01-12T02:30:00Z'), keep: 2, log, timeZone: 'Europe/Paris' });
    const names = (await readdir(join(root, 'exports'))).sort();
    expect(names).toEqual(['2026-01-11_0330', '2026-01-12_0330', 'latest.txt']);
    expect(await readdir(join(root, 'photos', 'h1'))).toEqual(['i1-v2.webp']);
  });
});
