import type { MetadataRoute } from 'next';

/**
 * Web app manifest: lets owners add the dashboard to the phone's home screen
 * and open it full screen, like an app (Android: "Install app" / "Add to home
 * screen"; iOS: Share → "Add to Home Screen").
 *
 * The proxy must NOT gate this file or the icons: phones fetch them without
 * the session cookie, and a redirect to /login makes the install fall back to
 * a plain bookmark.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'TableFront',
    short_name: 'TableFront',
    description: 'Reservations, stays, appointments and classes by TableFront.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f5efe0',
    theme_color: '#f5efe0',
    icons: [
      { src: '/icons/icon-192.png?v=2', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
