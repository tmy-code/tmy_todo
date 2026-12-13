// The pure decisions of the nightly export: when to run, what to fetch, what to delete. No I/O here, so they are tested alone.

/** Milliseconds the zone is ahead of UTC at this instant. */
function zoneOffset(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant at which the wall clock of `timeZone` reads this date and time (DST-safe). */
function wallClockToInstant(y: number, m: number, d: number, hh: number, mm: number, timeZone: string): Date {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let instant = guess - zoneOffset(new Date(guess), timeZone);
  // Near a clock change the offset at the guess can differ from the offset at the result: settle it once more.
  instant = guess - zoneOffset(new Date(instant), timeZone);
  return new Date(instant);
}

/** The next time the wall clock of `timeZone` reads `hhmm` ("03:30"), strictly after `now`. */
export function nextRunAt(now: Date, hhmm: string, timeZone: string): Date {
  const [hh, mm] = hhmm.split(':').map(Number) as [number, number];
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const y = get('year');
  const m = get('month');
  const d = get('day');
  const today = wallClockToInstant(y, m, d, hh, mm, timeZone);
  if (today.getTime() > now.getTime()) return today;
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1));
  return wallClockToInstant(tomorrow.getUTCFullYear(), tomorrow.getUTCMonth() + 1, tomorrow.getUTCDate(), hh, mm, timeZone);
}

/** True when the last successful export is missing or older than `maxAgeHours` (the NAS may have been off at night). */
export function shouldCatchUp(lastOkAt: string | null, now: Date, maxAgeHours = 20): boolean {
  if (!lastOkAt) return true;
  const last = Date.parse(lastOkAt);
  if (Number.isNaN(last)) return true;
  return now.getTime() - last > maxAgeHours * 3600 * 1000;
}

const EXPORT_NAME = /^\d{4}-\d{2}-\d{2}_\d{4}$/;

/** "2026-12-13_0330", in the given time zone. */
export function exportName(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}_${get('hour')}${get('minute')}`;
}

/** The export folders to delete: everything but the `keep` newest. Other names (temporary folders, files) are left alone. */
export function exportsToPrune(names: string[], keep: number): string[] {
  const exports = names.filter((n) => EXPORT_NAME.test(n)).sort().reverse();
  return exports.slice(Math.max(0, keep));
}

/** 'photos/<hid>/<itemId>-v<version>.<ext>': the file a photo is saved in. */
export function photoFileName(hid: string, itemId: string, version: number, ext = 'webp'): string {
  return `photos/${hid}/${itemId}-v${version}.${ext}`;
}

function stemOf(file: string): string {
  const dot = file.lastIndexOf('.');
  return dot > file.lastIndexOf('/') ? file.slice(0, dot) : file;
}

/** The photos not yet saved on the NAS: those of items with a photo whose file (any extension) does not exist yet. */
export function photosToFetch(items: { id: string; photoVersion: number }[], hid: string, existing: Set<string>): { itemId: string; version: number }[] {
  const have = new Set([...existing].map(stemOf));
  return items.filter((i) => i.photoVersion > 0 && !have.has(stemOf(photoFileName(hid, i.id, i.photoVersion)))).map((i) => ({ itemId: i.id, version: i.photoVersion }));
}

/** The saved photo files no kept export refers to any more (the item was deleted or got a newer photo). */
export function unreferencedPhotos(keptItemSets: { hid: string; id: string; photoVersion: number }[][], files: string[]): string[] {
  const wanted = new Set<string>();
  for (const set of keptItemSets) for (const i of set) if (i.photoVersion > 0) wanted.add(stemOf(photoFileName(i.hid, i.id, i.photoVersion)));
  return files.filter((f) => !wanted.has(stemOf(f)));
}

function isBytes(v: object): boolean {
  return v instanceof Uint8Array;
}

/** Firestore values as plain JSON: timestamps as ISO text, bytes as base64, references as their path. */
export function toJson(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(toJson);
  const obj = value as Record<string, unknown>;
  if (typeof obj['toDate'] === 'function') return (obj['toDate'] as () => Date)().toISOString();
  if (isBytes(value)) return Buffer.from(value as Uint8Array).toString('base64');
  if (typeof obj['toUint8Array'] === 'function') return Buffer.from((obj['toUint8Array'] as () => Uint8Array)()).toString('base64');
  if (typeof obj['path'] === 'string' && typeof obj['collection'] === 'function') return obj['path'];
  if (typeof obj['latitude'] === 'number' && typeof obj['longitude'] === 'number') return { latitude: obj['latitude'], longitude: obj['longitude'] };
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toJson(v)]));
}
