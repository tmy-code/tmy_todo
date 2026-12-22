/** The launcher activity is exported: the extras of a tap are untrusted. */
export function notificationRoute(data: unknown): string | null {
  const route = (data as { route?: unknown } | null | undefined)?.route;
  if (typeof route !== 'string') return null;
  return route === '/' || /^\/tache\/[A-Za-z0-9]{20}$/.test(route) ? route : null;
}
