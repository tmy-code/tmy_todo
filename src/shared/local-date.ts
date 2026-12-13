/** Use the requested zone only to find "today". Arithmetic below is on wall-clock values, even across a DST change. */
export function todayIso(now: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('fr-FR', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function addDaysIso(date: string, days: number): string {
  return addMinutesLocal(date, '00:00', days * 1440).date;
}

export function addMinutesLocal(date: string, time: string, minutes: number): { date: string; time: string } {
  const value = new Date(`${date}T${time}:00Z`);
  value.setUTCMinutes(value.getUTCMinutes() + minutes);
  const iso = value.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export function compareIso(a: string, b: string): number {
  return a === b ? 0 : a < b ? -1 : 1;
}
