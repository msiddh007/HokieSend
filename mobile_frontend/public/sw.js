/* HokieSend Web Push Service Worker */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      data = { title: 'HokieSend', body: event.data.text() };
    }
  }

  const title = data.title || 'HokieSend';
  const options = {
    body: data.body || 'Open HokieSend to view your update.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    vibrate: [140, 60, 140],
    tag: data.conversation_id
      ? `chat-${data.conversation_id}`
      : data.notification_id
        ? `notif-${data.notification_id}`
        : 'hokiesend-alert',
    renotify: true,
    data: {
      url: data.url || '/',
      type: data.type || null,
      conversation_id: data.conversation_id ?? null,
      post_id: data.post_id ?? null,
      actor_id: data.actor_id ?? null,
      notification_id: data.notification_id ?? null,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = event.notification.data || {};
  const targetUrl = notifData.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({ type: 'hokiesend.notification_click', data: notifData });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
