// Service Worker for EMA Surveys PWA - handles push notifications
self.addEventListener('push', function (event) {
  let data = { title: 'New Survey Available', body: 'You have a new survey to complete.' };

  try {
    if (event.data) {
      data = event.data.json();
    }
  } catch {
    // Use defaults if parsing fails
  }

  const options = {
    body: data.body || 'Tap to open your surveys.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    vibrate: [100, 50, 100],
    data: {
      url: self.registration.scope,
      surveyId: data.surveyId || null,
      scheduleId: data.scheduleId || null,
    },
    actions: [{ action: 'open', title: 'Open Surveys' }],
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || 'EMA Surveys', options),
      self.clients.matchAll({ type: 'window' }).then((clientList) => {
        for (const client of clientList) {
          client.postMessage({ type: 'PUSH_RECEIVED' });
        }
      }),
    ])
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  const surveyId = event.notification.data?.surveyId;
  const scheduleId = event.notification.data?.scheduleId;

  let targetUrl = self.registration.scope;
  if (surveyId && scheduleId) {
    targetUrl += `survey/${surveyId}?scheduleId=${scheduleId}`;
  } else if (surveyId) {
    targetUrl += `survey/${surveyId}`;
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      // Focus existing window if available and send a message to React Router
      for (const client of clientList) {
        if (client.url.includes(self.registration.scope) && 'focus' in client) {
          let relativeUrl = targetUrl.replace(self.registration.scope, '/');
          if (!relativeUrl.startsWith('/')) relativeUrl = '/' + relativeUrl;

          return client.focus().then(() => {
            client.postMessage({
              type: 'EXPO_ROUTER_PUSH',
              url: relativeUrl,
            });
          });
        }
      }
      // Otherwise open new window
      return self.clients.openWindow(targetUrl);
    })
  );
});

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});
