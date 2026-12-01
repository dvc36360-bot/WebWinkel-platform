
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
    url: 'notifications.html',
    tag: 'webwinkel-notification'
  };

  try {
    if (event.data) {
      data = { ...data, ...event.data.json() };
    }
  } catch (error) {
    console.error('Push data error:', error);
  }

  const icon = new URL(
    'file_00000000ef6c8211931d18d9f411455e.png',
    self.registration.scope
  ).href;

  const target = new URL(
    data.url || 'notifications.html',
    self.registration.scope
  ).href;

  const options = {
    body: data.body || 'You have a new update.',
    icon,
    badge: icon,

    // Use a stable tag supplied for the event
    tag: data.tag || 'webwinkel-' + Date.now(),

    // Do not repeatedly alert when replacing a notification
    renotify: false,

    // Allow normal notification dismissal
    requireInteraction: false,

    timestamp: Date.now(),

    data: {
      url: target
    },

    actions: [
      {
        action: 'open',
        title: 'Open WebWinkel'
      }
    ]
  };

  event.waitUntil(
    self.registration.showNotification(
      data.title || 'WebWinkel',
      options
    )
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();

  const target =
    event.notification.data?.url ||
    self.registration.scope;

  event.waitUntil(
    self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    }).then(async windowClients => {
      for (const client of windowClients) {
        if (
          new URL(client.url).origin ===
          new URL(self.registration.scope).origin
        ) {
          await client.navigate(target);
          return client.focus();
        }
      }

      return self.clients.openWindow(target);
    })
  );
});

self.addEventListener('notificationclose', () => {});
