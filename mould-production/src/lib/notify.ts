// Installable app (PWA) notifications. They are shown by the service worker, so they work for an installed app
// that is open or minimised. Messages when the app is closed come from the email / WhatsApp escalation.

export const notificationsSupported = () => typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator;

export function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js").catch(() => {});
  });
}

export async function enableNotifications(): Promise<NotificationPermission> {
  if (!notificationsSupported()) return "denied";
  return Notification.requestPermission();
}

export async function pushLocal(title: string, body: string, tag: string) {
  if (!notificationsSupported() || Notification.permission !== "granted") return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) await reg.showNotification(title, { body, tag, icon: import.meta.env.BASE_URL + "icon-512.png", badge: import.meta.env.BASE_URL + "icon-512.png" });
    else new Notification(title, { body, tag, icon: import.meta.env.BASE_URL + "icon-512.png" });
  } catch {
    /* ignore */
  }
}
