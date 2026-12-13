/** "1 article", "3 articles". */
export function pluriel(n: number, one: string, many: string): string {
  return n === 1 || n === 0 ? one : many;
}

/** "3 articles" with the number formatted for French. */
export function formatCount(n: number, one: string, many: string): string {
  return `${new Intl.NumberFormat('fr-FR').format(n)} ${pluriel(n, one, many)}`;
}

/** "13/12/2026 14:05". */
export function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
}
