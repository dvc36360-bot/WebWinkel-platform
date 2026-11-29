
self.addEventListener('install', event => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

// Receive push notifications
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
    body: data.body,
    icon: icon,
    badge: icon,

    tag: data.tag || 'webwinkel-notification',
    renotify: true,

    silent: false,
    vibrate: [200, 100, 200, 100, 300],

    requireInteraction: true,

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

// Notification clicked
self.addEventListener('notificationclick', event => {
  event.notification.close();

  const target =
    event.notification.data?.url ||
    self.registration.scope;

  event.waitUntil(
    clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    }).then(windowClients => {

      for (const client of windowClients) {
        if ('focus' in client) {
          client.navigate(target);
          return client.focus();
        }
      }

      return clients.openWindow(target);
    })
  );
});

// Notification action clicked
self.addEventListener('notificationclose', event => {
  // Notification dismissed.
});
