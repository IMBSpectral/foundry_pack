// Service worker: makes the app installable and shows notifications. It does not cache pages.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: "Mould production", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Mould production", {
      body: data.body || "",
      icon: new URL("icon-512.png", self.registration.scope).href,
      badge: new URL("icon-512.png", self.registration.scope).href,
      tag: data.tag,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if ("focus" in c && c.url.startsWith(self.registration.scope)) return c.focus();
      return self.clients.openWindow(self.registration.scope);
    }),
  );
});
