// Reminders, two ways:
// 1. Push (app closed): once notifications are allowed and you're signed in, this device is
//    registered in Supabase and the send-reminders Edge Function pushes each reminder.
// 3. Android app (Capacitor): every upcoming reminder is scheduled on the phone itself, so it
//    fires on time even when the app is closed or offline, with no server involved.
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
const cap = window.Capacitor;
export const isNative = !!cap?.isNativePlatform?.();
const LN = isNative ? (cap.registerPlugin ? cap.registerPlugin('LocalNotifications') : cap.Plugins?.LocalNotifications) : null;
let nativePerm = 'default';   // granted | denied | default
let onOpenTask = () => {};
export const setOnOpenTask = (fn) => { onOpenTask = fn; };

export const setOnChange = (fn) => { onChange = fn; };
export const supported = () => isDesktop || !!LN || 'Notification' in window;
export function permission() {
  if (isDesktop) return 'granted';
  if (LN) return nativePerm;
  return supported() ? Notification.permission : 'unsupported';
}
const mapPerm = (p) => (p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'default');
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window;

// What the sidebar should say about closed-app reminders.
export function pushStatus() {
  if (isDesktop) return { state: 'desktop' };
  if (LN) return { state: nativePerm === 'granted' ? 'native' : 'needs-permission' };
  if (!store.isConfigured()) return { state: 'not-configured' };
  if (!pushSupported()) return { state: 'unsupported' };
  if (!store.getUser()) return { state: 'needs-signin' };
  if (permission() !== 'granted') return { state: 'needs-permission' };
  return { state: pushState, error: pushError };
}

export async function requestPermission() {
  if (LN) {
    nativePerm = mapPerm((await LN.requestPermissions()).display);
    scheduleNative();
    onChange();
    return nativePerm;
  }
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
  if (isDesktop || LN || !store.getUser() || !pushSupported() || permission() !== 'granted') return Promise.resolve();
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

// Stable 31-bit notification id from a task id (Android needs an integer).
function notifId(taskId) {
  let h = 0;
  for (const c of taskId) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return Math.abs(h) || 1;
}

// Replace everything scheduled on the phone with the upcoming reminders.
let scheduling = Promise.resolve();
let scheduleTimer = null;
function scheduleNative() {
  if (!LN || nativePerm !== 'granted') return;
  clearTimeout(scheduleTimer);
  scheduleTimer = setTimeout(() => {
    scheduling = scheduling.then(async () => {
      const now = Date.now();
      const upcoming = store.tasks()
        .filter((t) => t.reminder_at && !t.completed_at && Date.parse(t.reminder_at) > now)
        .sort((a, b) => Date.parse(a.reminder_at) - Date.parse(b.reminder_at))
        .slice(0, 60);
      const pending = (await LN.getPending()).notifications || [];
      if (pending.length) await LN.cancel({ notifications: pending.map((n) => ({ id: n.id })) });
      if (upcoming.length) {
        await LN.schedule({
          notifications: upcoming.map((t) => ({
            id: notifId(t.id),
            title: t.title || 'Reminder',
            body: t.notes ? t.notes.slice(0, 120) : 'Reminder from DailyLife',
            schedule: { at: new Date(t.reminder_at), allowWhileIdle: true },
            extra: { taskId: t.id },
          })),
        });
      }
    }).catch((e) => console.error('Scheduling reminders failed', e));
  }, 500);
}

function check() {
  if (LN || permission() !== 'granted') return;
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

async function startNative() {
  try { nativePerm = mapPerm((await LN.checkPermissions()).display); } catch { nativePerm = 'default'; }
  onChange();
  LN.addListener('localNotificationActionPerformed', (e) => {
    const id = e.notification?.extra?.taskId;
    if (id) onOpenTask(id);
  });
  store.subscribe(scheduleNative);
  scheduleNative();
}

export function start() {
  if (LN) { startNative(); return; }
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
