import { expect, it } from 'vitest';
import { notificationRoute } from './notification-route.ts';

it('accepts only the home screen and one task', () => {
  expect(notificationRoute({ route: '/' })).toBe('/');
  expect(notificationRoute({ route: '/tache/AbCdEfGhIj0123456789' })).toBe('/tache/AbCdEfGhIj0123456789');
  for (const route of ['/reglages', '/tache/nouvelle', '/tache/AbCdEfGhIj0123456789/modifier', '/tache/../reglages', 'https://example.com', '', 1, null]) {
    expect(notificationRoute({ route })).toBeNull();
  }
  for (const data of [undefined, null, 'texte', {}]) expect(notificationRoute(data)).toBeNull();
});
