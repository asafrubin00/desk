import type { MetadataRoute } from 'next';

// Lets the Desk be added to a phone's Home Screen as an app, which iPhones need before
// they allow notifications (price alerts).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Desk',
    short_name: 'Desk',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#0d1520',
    theme_color: '#0d1520',
    icons: [
      { src: '/apple-icon', sizes: '180x180', type: 'image/png' },
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  };
}
