// Reminders, two ways:
// 1. Push (app closed): once notifications are allowed and you're signed in, this device is
//    registered in Supabase and the send-reminders Edge Function pushes each reminder.
// 2. In-app (fallback): checks every 20 seconds while the app is open. Covers local-only mode
//    and push not being set up. Both use the task id as the notification tag, so when both
//    fire you get one notification, not two.

import * as store from './store.js';

const SEEN_KEY = 'dailylife.notified';
let seen = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'));
let pushState = 'pending';   // pending | on | error
let pushError = '';
let onChange = () => {};

// The desktop app (desktop/app.py) serves the page from this fixed address and shows
// reminders as Windows notifications itself, while it runs in the tray.
export const isDesktop = location.origin === 'http://127.0.0.1:47821';

export const setOnChange = (fn) => { onChange = fn; };
export const supported = () => isDesktop || 'Notification' in window;
export const permission = () => (isDesktop ? 'granted' : supported() ? Notification.permission : 'unsupported');
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window;

// What the sidebar should say about closed-app reminders.
export function pushStatus() {
  if (isDesktop) return { state: 'desktop' };
  if (!store.isConfigured()) return { state: 'not-configured' };
  if (!pushSupported()) return { state: 'unsupported' };
  if (!store.getUser()) return { state: 'needs-signin' };
  if (permission() !== 'granted') return { state: 'needs-permission' };
  return { state: pushState, error: pushError };
}

export async function requestPermission() {
  if (!supported()) return 'unsupported';
  const p = await Notification.requestPermission();
  if (p === 'granted') ensurePush();
  return p;
}

function keyBytes(b64url) {
  const b64 = (b64url + '='.repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function sameKey(buf, bytes) {
  if (!buf) return true; // browser doesn't expose it; assume unchanged
  const a = new Uint8Array(buf);
  return a.length === bytes.length && a.every((v, i) => v === bytes[i]);
}

let ensuring = null;
export function ensurePush() {
  if (isDesktop || !store.getUser() || !pushSupported() || permission() !== 'granted') return Promise.resolve();
  if (ensuring) return ensuring;
  ensuring = (async () => {
    try {
      const vapid = await store.getVapidKey();
      if (!vapid) throw new Error('push is not set up on the server yet');
      const reg = await navigator.serviceWorker.ready;
      const key = keyBytes(vapid);
      let sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub.options?.applicationServerKey, key)) { await sub.unsubscribe(); sub = null; }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await store.savePushSubscription(sub);
      pushState = 'on';
      pushError = '';
    } catch (e) {
      console.error('Push setup failed', e);
      pushState = 'error';
      pushError = e.message || String(e);
    } finally {
      ensuring = null;
      onChange();
    }
  })();
  return ensuring;
}

async function show(task) {
  const title = task.title || 'Reminder';
  if (isDesktop) {
    window.pywebview?.api?.notify(title, task.notes ? task.notes.slice(0, 120) : '');
    return;
  }
  const opts = {
    body: task.notes ? task.notes.slice(0, 120) : 'Reminder from DailyLife',
    tag: task.id,
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { taskId: task.id },
  };
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) reg.showNotification(title, opts);
  else new Notification(title, opts);
}

function check() {
  if (permission() !== 'granted') return;
  const nowMs = Date.now();
  let changed = false;
  for (const t of store.tasks()) {
    if (!t.reminder_at || t.completed_at) continue;
    const key = `${t.id}@${t.reminder_at}`;
    if (seen.has(key)) continue;
    const at = Date.parse(t.reminder_at);
    if (at <= nowMs) {
      seen.add(key);
      changed = true;
      // Skip reminders more than a week stale instead of flooding on first open.
      if (nowMs - at < 7 * 86400000) show(t);
    }
  }
  if (changed) {
    // Keep the seen list bounded to reminders that still exist.
    const live = new Set(store.tasks().map((t) => `${t.id}@${t.reminder_at}`));
    seen = new Set([...seen].filter((k) => live.has(k)));
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
  }
}

export function start() {
  check();
  setInterval(check, 20000);
  document.addEventListener('visibilitychange', check);
  // Register for push whenever someone signs in on this device (and once at startup).
  let lastUser = null;
  const onStore = () => {
    const id = store.getUser()?.id ?? null;
    if (id && id !== lastUser) ensurePush();
    lastUser = id;
  };
  store.subscribe(onStore);
  onStore();
  // Retry a failed setup (e.g. server keys not created yet) when the app comes back into view.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && pushState === 'error') ensurePush();
  });
}
