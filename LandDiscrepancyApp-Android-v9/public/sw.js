// Minimal online-only service worker (required for "Install app"). No offline caching: the server does the work.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
