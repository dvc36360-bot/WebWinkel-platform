
self.addEventListener('install', event => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', event => {
  let data = {
    title: 'WebWinkel',
    body: 'You have a new update.',
    url: 'notifications.html'
  };

  try {
    if (event.data) {
      data = { ...data, ...event.data.json() };
    }
  } catch (_) {}

  const icon = new URL(
    'file_00000000ef6c8211931d18d9f411455e.png',
    self.registration.scope
  ).href;

  const target = new URL(
    data.url || 'notifications.html',
    self.registration.scope
  ).href;

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: icon,
      badge: icon,
      data: { url: target },
      tag: data.tag || 'webwinkel-notification'
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();

  const target = event.notification.data?.url ||
    self.registration.scope;

  event.waitUntil(clients.openWindow(target));
});
