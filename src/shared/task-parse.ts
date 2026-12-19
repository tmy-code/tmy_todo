// Natural-language task input, in French, like Todoist's quick add: « Dentiste lundi 14h30 pendant 45 min @cabinet ».
// Pure: the screen passes today's date and the current time, and gets back the title and the recognized fields, with the
// position of each recognized piece of text so it can highlight it. A word preceded by « \ » is never recognized.
import { addDaysIso, compareIso } from './local-date.ts';
import type { TaskSlot } from './types.ts';

/** What a chip on the screen stands for. Dismissing a chip turns off its kind until the field is emptied. */
export type ParseKind = 'when' | 'due' | 'place' | 'personal' | 'claim';

export interface ParsedToken {
  kind: ParseKind;
  start: number;
  end: number;
}

export interface ParsedTask {
  title: string;
  slot: TaskSlot | null;
  dueDate: string | null;
  place: string;
  personal: boolean;
  claim: boolean;
  /** In text order. */
  tokens: ParsedToken[];
}

export const DEFAULT_DURATION_MIN = 60;
const PART_OF_DAY: Record<string, string> = { matin: '09:00', midi: '12:00', 'après-midi': '14:00', soir: '19:00' };

const MONTHS: [RegExp, number][] = [
  [/^janv/, 1], [/^f[ée]v/, 2], [/^mars/, 3], [/^avr/, 4], [/^mai/, 5], [/^juin/, 6],
  [/^juil/, 7], [/^ao[uû]/, 8], [/^sept/, 9], [/^oct/, 10], [/^nov/, 11], [/^d[ée]c/, 12],
];
const MONTH = '(janvier|janv\\.?|f[ée]vrier|f[ée]vr?\\.?|mars|avril|avr\\.?|mai|juin|juillet|juil\\.?|ao[uû]t|septembre|sept\\.?|octobre|oct\\.?|novembre|nov\\.?|d[ée]cembre|d[ée]c\\.?)';
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const WEEKDAY = `(${WEEKDAYS.join('|')})`;
const NUMBER_WORDS: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinze: 15,
};
const COUNT = `(\\d{1,3}|${Object.keys(NUMBER_WORDS).join('|')})`;
const PART = '(matin|après-midi|apres-midi|soir)';
const APOS = "['’]";

/** Not inside a word, and not escaped with « \ ». */
const START = '(?<![\\p{L}\\p{N}\\\\])';
const END = '(?![\\p{L}\\p{N}])';

interface DayMatch {
  date: string;
  /** From « matin », « soir »…, used when no clock time is given. */
  part: string | null;
}

/** Each pattern reads a date from its match, or returns null to reject it (« 31/02 »). */
const DAY_PATTERNS: [string, (m: RegExpExecArray, today: string) => string | null][] = [
  [`aujourd${APOS}hui|auj`, (_m, today) => today],
  [`apr[èe]s-demain`, (_m, today) => addDaysIso(today, 2)],
  ['demain', (_m, today) => addDaysIso(today, 1)],
  [`(?:ce |cette |le )?${WEEKDAY}(?: (prochaine?))?`, (m, today) => nextWeekday(today, WEEKDAYS.indexOf(m[1]!.toLowerCase()), !!m[2])],
  [`(?:la )?semaine prochaine`, (_m, today) => nextWeekday(today, 1, true)],
  [`(?:ce )?week-?end`, (_m, today) => weekendDay(today)],
  [`(?:le )?mois prochain`, (_m, today) => firstOfNextMonth(today)],
  [`dans ${COUNT} (jours?|semaines?|mois)`, (m, today) => inCount(today, count(m[1]!), m[2]!.toLowerCase())],
  [`(?:le )?(\\d{1,2})(?:er)? ${MONTH}(?: (\\d{4}))?`, (m, today) => dayMonth(today, Number(m[1]), monthNumber(m[2]!), m[3])],
  [`(?:le )?(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?`, (m, today) => dayMonth(today, Number(m[1]), Number(m[2]), m[3])],
  [`le (\\d{1,2})(?:er)?(?![/.:h])`, (m, today) => dayOnly(today, Number(m[1]))],
];

// Not the « 2 h » of « pendant 2 h » or « dans 2 heures ».
const TIME = `(?<!pendant |dans )(?:à |a )?(?:(\\d{1,2}) ?(?:h|heures?) ?(\\d{2})?|(\\d{1,2}):(\\d{2})|(midi|minuit))`;
const DURATION = `pendant (?:(\\d{1,3}) ?(?:min|minutes?|mn)|(\\d{1,2}|une) ?(?:h|heures?)(?: ?(\\d{2})| et demie)?|une demi-heure)`;

function rx(source: string): RegExp {
  return new RegExp(`${START}(?:${source})${END}`, 'giu');
}

const DAY_RX = DAY_PATTERNS.map(([source, read]) => [rx(`(?:${source})(?: ${PART})?`), read] as const);
const TODAY_PART_RX = rx(`(?:ce |cet )${PART}`);
const TIME_RX = rx(TIME);
const DURATION_RX = rx(DURATION);
const DUE_PREFIX = 'avant (?:le |la |)';
const DUE_RX = DAY_PATTERNS.map(([source, read]) => [rx(`${DUE_PREFIX}(?:${source})`), read] as const);
const PLACE_RX = /(?<![\p{L}\p{N}\\])@([^\s@#!]*[^\s@#!.,;:?])/gu;
const PERSONAL_RX = rx('#perso');
const CLAIM_RX = rx('!moi');

export function parseTask(input: string, today: string, nowTime: string, off: ReadonlySet<ParseKind> = new Set()): ParsedTask {
  const taken: ParsedToken[] = [];
  const free = (start: number, end: number) => taken.every((t) => end <= t.start || start >= t.end);
  /** The first match of any of the patterns, earliest in the text, that does not overlap what is already taken. */
  function first<T>(patterns: (readonly [RegExp, (m: RegExpExecArray) => T | null])[]): { m: RegExpExecArray; value: T } | null {
    let best: { m: RegExpExecArray; value: T } | null = null;
    for (const [pattern, read] of patterns) {
      pattern.lastIndex = 0;
      for (let m = pattern.exec(input); m; m = pattern.exec(input)) {
        if (best && m.index >= best.m.index) break;
        if (!free(m.index, m.index + m[0].length)) continue;
        const value = read(m);
        if (value !== null) {
          best = { m, value };
          break;
        }
      }
    }
    return best;
  }
  const take = (kind: ParseKind, m: RegExpExecArray) => taken.push({ kind, start: m.index, end: m.index + m[0].length });

  let dueDate: string | null = null;
  if (!off.has('due')) {
    const due = first(DUE_RX.map(([pattern, read]) => [pattern, (m: RegExpExecArray) => read(m, today)] as const));
    if (due) {
      dueDate = due.value;
      take('due', due.m);
    }
  }

  let slot: TaskSlot | null = null;
  if (!off.has('when')) {
    const day = first<DayMatch>([
      [TODAY_PART_RX, (m) => ({ date: today, part: partTime(m[1]!) })],
      ...DAY_RX.map(([pattern, read]) => [pattern, (m: RegExpExecArray) => {
        const date = read(m, today);
        const part = m[m.length - 1];
        return date ? { date, part: part ? partTime(part) : null } : null;
      }] as const),
    ]);
    if (day) take('when', day.m);
    const clock = first<string>([[TIME_RX, readTime]]);
    if (clock) take('when', clock.m);
    let time = clock ? afterPart(clock.value, day?.value.part ?? null) : day?.value.part ?? null;
    let date = day?.value.date ?? null;
    if (!date && time) date = compareIso(time, nowTime) > 0 ? today : addDaysIso(today, 1);
    if (date) {
      let durationMin = DEFAULT_DURATION_MIN;
      if (time) {
        const duration = first<number>([[DURATION_RX, readDuration]]);
        if (duration) {
          durationMin = duration.value;
          take('when', duration.m);
        }
      } else time = null;
      slot = { date, time, durationMin };
    }
  }

  let place = '';
  if (!off.has('place')) {
    const match = first<string>([[PLACE_RX, (m) => m[1]!.replace(/_/g, ' ')]]);
    if (match) {
      place = match.value;
      take('place', match.m);
    }
  }
  const flag = (kind: ParseKind, pattern: RegExp) => {
    if (off.has(kind)) return false;
    const match = first<true>([[pattern, () => true]]);
    if (match) take(kind, match.m);
    return !!match;
  };
  const personal = flag('personal', PERSONAL_RX);
  const claim = flag('claim', CLAIM_RX);

  taken.sort((a, b) => a.start - b.start);
  let title = '';
  let at = 0;
  for (const t of taken) {
    title += `${input.slice(at, t.start)} `;
    at = t.end;
  }
  title += input.slice(at);
  title = title.replace(/\\(?=\S)/g, '').replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
  return { title, slot, dueDate, place, personal, claim, tokens: taken };
}

function count(word: string): number {
  return NUMBER_WORDS[word.toLowerCase()] ?? Number(word);
}

function monthNumber(word: string): number {
  const lower = word.toLowerCase();
  return MONTHS.find(([pattern]) => pattern.test(lower))![1];
}

function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Today counts, unless « prochain » asks for a later one. */
function nextWeekday(today: string, target: number, later: boolean): string {
  let days = (target - weekday(today) + 7) % 7;
  if (later && days === 0) days = 7;
  return addDaysIso(today, days);
}

/** Saturday, or today during the weekend. */
function weekendDay(today: string): string {
  return weekday(today) === 0 ? today : nextWeekday(today, 6, false);
}

function firstOfNextMonth(today: string): string {
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  return month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`;
}

function inCount(today: string, n: number, unit: string): string | null {
  if (n < 1 || n > 365) return null;
  if (unit.startsWith('jour')) return addDaysIso(today, n);
  if (unit.startsWith('semaine')) return addDaysIso(today, n * 7);
  let [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) + n];
  year += Math.floor((month - 1) / 12);
  month = ((month - 1) % 12) + 1;
  // The 31st in a 30-day month becomes the month's last day.
  return validDate(year, month, Math.min(Number(today.slice(8, 10)), daysIn(year, month)));
}

/** With no year, the next time this day comes (this year, or next year if it is past). */
function dayMonth(today: string, day: number, month: number, yearText: string | undefined): string | null {
  if (yearText) {
    const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
    return validDate(year, month, day);
  }
  const year = Number(today.slice(0, 4));
  const date = validDate(year, month, day);
  if (date && compareIso(date, today) >= 0) return date;
  return validDate(year + 1, month, day);
}

/** « le 24 »: this month, or next month if it is past or the month is too short. */
function dayOnly(today: string, day: number): string | null {
  if (day < 1 || day > 31) return null;
  let [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  for (let i = 0; i < 3; i++) {
    const date = validDate(year, month, day);
    if (date && compareIso(date, today) >= 0) return date;
    [year, month] = month === 12 ? [year + 1, 1] : [year, month + 1];
  }
  return null;
}

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function validDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function partTime(word: string): string {
  return PART_OF_DAY[word.toLowerCase().replace('apres', 'après')]!;
}

function readTime(m: RegExpExecArray): string | null {
  if (m[5]) return m[5].toLowerCase() === 'midi' ? '12:00' : '00:00';
  const hour = Number(m[1] ?? m[3]);
  const minute = Number(m[2] ?? m[4] ?? 0);
  return hour > 23 || minute > 59 ? null : `${pad(hour)}:${pad(minute)}`;
}

/** « demain soir 8h » is 20:00. */
function afterPart(time: string, part: string | null): string {
  const hour = Number(time.slice(0, 2));
  if (part && compareIso(part, '12:00') > 0 && hour >= 1 && hour < 12) return `${pad(hour + 12)}${time.slice(2)}`;
  return time;
}

function readDuration(m: RegExpExecArray): number | null {
  let minutes: number;
  if (m[1]) minutes = Number(m[1]);
  else if (m[2]) minutes = (m[2].toLowerCase() === 'une' ? 1 : Number(m[2])) * 60 + (m[3] ? Number(m[3]) : /demie$/i.test(m[0]) ? 30 : 0);
  else minutes = 30;
  return minutes >= 5 && minutes <= 24 * 60 ? minutes : null;
}
