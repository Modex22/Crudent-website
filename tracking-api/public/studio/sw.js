// Admin data always comes from the server. Clear the old cache-all worker's data.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith('crudent-studio-')) await caches.delete(key);
  }
  await self.clients.claim();
})()));
