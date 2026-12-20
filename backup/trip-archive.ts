import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// The yearly shopping archive (docs/adr/0011): built from each night's export folder, so it costs no Firestore read. The app
// purges trips after 365 days; entries here are never removed. Own small types: this folder does not import from ../src.

export interface ArchivedLine {
  itemId: string;
  name: string;
  refId: string | null;
  refName: string;
  barcode: string;
}

export interface ArchivedTrip {
  id: string;
  householdId: string;
  date: number;
  shopId: string | null;
  shopName: string;
  finishedBy: string;
  finishedByName: string;
  lines: ArchivedLine[];
}

type Exported = { id: string; data: Record<string, unknown> }[];

const text = (x: unknown): string => String(x ?? '');
const record = (x: unknown): Record<string, unknown> => (typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {});

/** The trips of one household with the names of shops, people and references resolved. Bad documents are skipped. */
export function archiveEntries(hid: string, trips: Exported, household: Record<string, unknown> | undefined, shops: Exported, items: Exported): ArchivedTrip[] {
  const memberNames = record(household?.['memberNames']);
  const out: ArchivedTrip[] = [];
  for (const t of trips) {
    const d = t.data;
    if (typeof d['date'] !== 'number' || !Number.isFinite(d['date']) || !Array.isArray(d['lines'])) continue;
    const shopId = d['shopId'] == null ? null : text(d['shopId']);
    const lines: ArchivedLine[] = (d['lines'] as unknown[]).map((raw) => {
      const l = record(raw);
      const refId = l['refId'] == null ? null : text(l['refId']);
      const refs = items.find((i) => i.id === text(l['itemId']))?.data['refs'];
      const ref = refId && Array.isArray(refs) ? (refs as unknown[]).map(record).find((r) => r['id'] === refId) : undefined;
      return { itemId: text(l['itemId']), name: text(l['name']), refId, refName: text(ref?.['name']), barcode: text(l['barcode']) };
    });
    out.push({
      id: t.id,
      householdId: hid,
      date: d['date'],
      shopId,
      shopName: shopId ? text(shops.find((s) => s.id === shopId)?.data['name']) : '',
      finishedBy: text(d['finishedBy']),
      finishedByName: text(memberNames[text(d['finishedBy'])]),
      lines,
    });
  }
  return out;
}

/** Keyed by id, nothing is ever removed; incoming wins, except that an empty name does not erase a known one. Oldest first. */
export function mergeArchive(existing: ArchivedTrip[], incoming: ArchivedTrip[]): ArchivedTrip[] {
  const byId = new Map(existing.map((t) => [t.id, t]));
  for (const t of incoming) {
    const old = byId.get(t.id);
    byId.set(t.id, {
      ...t,
      shopName: t.shopName || old?.shopName || '',
      finishedByName: t.finishedByName || old?.finishedByName || '',
      lines: t.lines.map((l) => ({ ...l, refName: l.refName || old?.lines.find((o) => o.itemId === l.itemId)?.refName || '' })),
    });
  }
  return [...byId.values()].sort((a, b) => a.date - b.date || (a.id < b.id ? -1 : 1));
}

function parts(date: number, timeZone: string): Record<string, string> {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return Object.fromEntries(fmt.formatToParts(new Date(date)).map((p) => [p.type, p.value]));
}

export function yearOf(date: number, timeZone: string): string {
  return parts(date, timeZone)['year']!;
}

function field(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Excel (French): BOM, `;` separators, CRLF, one row per article. */
export function tripsCsv(trips: ArchivedTrip[], timeZone: string): string {
  const rows = ['Date;Magasin;Article;Référence;Code-barres;Qui'];
  for (const t of trips) {
    const p = parts(t.date, timeZone);
    const when = `${p['day']}/${p['month']}/${p['year']} ${p['hour']}:${p['minute']}`;
    for (const l of t.lines) {
      // ="…" keeps Excel from turning a barcode into 4E+12.
      const code = /^\d+$/.test(l.barcode) ? `="${l.barcode}"` : field(l.barcode);
      rows.push([when, field(t.shopName), field(l.name), field(l.refName), code, field(t.finishedByName)].join(';'));
    }
  }
  return `﻿${rows.join('\r\n')}\r\n`;
}

/** A missing file gives `fallback`; an unreadable one throws, so a damaged archive is never overwritten. */
async function readJson<T>(file: string, fallback: T): Promise<T> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
    throw e;
  }
  return JSON.parse(raw) as T;
}

async function writeAtomic(file: string, content: string): Promise<void> {
  await writeFile(`${file}.tmp`, content);
  await rename(`${file}.tmp`, file);
}

/**
 * Reads `exports/<name>/households.json` and `households/<hid>/{trips,shops,items}.json`, merges the trips into
 * `archive/courses-<year>.json` and `.csv` for each year present, and returns how many trips those files hold.
 */
export async function updateTripArchive(root: string, exportName: string, timeZone: string, log: (l: string) => void): Promise<number> {
  const dir = join(root, 'exports', exportName);
  const households = await readJson<Exported>(join(dir, 'households.json'), []);
  const incoming: ArchivedTrip[] = [];
  for (const h of households) {
    const read = (name: string) => readJson<Exported>(join(dir, 'households', h.id, `${name}.json`), []);
    incoming.push(...archiveEntries(h.id, await read('trips'), h.data, await read('shops'), await read('items')));
  }
  const years = [...new Set(incoming.map((t) => yearOf(t.date, timeZone)))].sort();
  const archiveDir = join(root, 'archive');
  await mkdir(archiveDir, { recursive: true });
  let total = 0;
  for (const year of years) {
    const base = join(archiveDir, `courses-${year}`);
    const merged = mergeArchive(await readJson<ArchivedTrip[]>(`${base}.json`, []), incoming.filter((t) => yearOf(t.date, timeZone) === year));
    await writeAtomic(`${base}.json`, JSON.stringify(merged, null, 2));
    await writeAtomic(`${base}.csv`, tripsCsv(merged, timeZone));
    total += merged.length;
  }
  log(`archive: ${total} trips`);
  return total;
}
