// Password-locked tasks.
// A locked task keeps its title, notes, steps and links only as AES-256-GCM ciphertext in
// tasks.locked; the plain columns are emptied. The key comes from the password through
// PBKDF2-SHA256, so the password itself is never stored anywhere: forget it and the
// contents can't be recovered. Due date, reminder, priority and list stay readable so
// Planned and reminders keep working.
//
// Unlocking keeps the key and the decrypted fields in memory on this device only, until
// the task is closed or locked again. Edits made while unlocked are re-encrypted before
// they are saved, so plaintext never reaches the cache or the server.

import * as store from './store.js';

const ITERATIONS = 310000;
const CONTENT = ['title', 'notes', 'steps', 'links'];
const sessions = new Map(); // task id -> { key, salt, iter, plain }

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

async function seal(session) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, session.key, enc.encode(JSON.stringify(session.plain)));
  return { v: 1, kdf: 'PBKDF2-SHA256', iter: session.iter, salt: b64(session.salt), iv: b64(iv), ct: b64(ct) };
}

const pick = (t) => ({ title: t.title, notes: t.notes, steps: t.steps, links: t.links });
const blank = { title: '', notes: '', steps: [], links: [] };

export const isLocked = (t) => Boolean(t?.locked);
export const isOpen = (id) => sessions.has(id);

// The task as the app should show it: decrypted fields while unlocked on this device.
export function view(t) {
  if (!t || !t.locked) return t;
  const s = sessions.get(t.id);
  return s ? { ...t, ...s.plain } : t;
}

export async function lock(id, password) {
  const t = store.getTask(id);
  if (!t || t.locked) return;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const session = { key: await deriveKey(password, salt, ITERATIONS), salt, iter: ITERATIONS, plain: pick(t) };
  store.updateTask(id, { ...blank, locked: await seal(session) });
  sessions.delete(id);
}

// Throws if the password is wrong (AES-GCM refuses to decrypt).
export async function unlock(id, password) {
  const t = store.getTask(id);
  if (!t?.locked) return;
  const { salt, iv, ct, iter } = t.locked;
  const s = unb64(salt);
  const key = await deriveKey(password, s, iter);
  let plain;
  try {
    plain = JSON.parse(new TextDecoder().decode(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct))));
  } catch {
    throw new Error('Wrong password');
  }
  sessions.set(id, { key, salt: s, iter, plain: { ...blank, ...plain } });
}

export const relock = (id) => sessions.delete(id);

// Needs the task unlocked first: puts the contents back in plain columns.
export async function removeLock(id) {
  const s = sessions.get(id);
  if (!s) return;
  await s.saving; // let a pending encrypted save land first, or it would re-lock the task
  store.updateTask(id, { ...s.plain, locked: null });
  sessions.delete(id);
}

// Use instead of store.updateTask for anything the detail panel edits.
export async function update(id, patch) {
  const t = store.getTask(id);
  if (!t) return;
  if (!t.locked) { store.updateTask(id, patch); return; }
  const s = sessions.get(id);
  const content = {};
  const rest = {};
  for (const [k, v] of Object.entries(patch)) (CONTENT.includes(k) ? content : rest)[k] = v;
  if (!Object.keys(content).length) { store.updateTask(id, rest); return; }
  if (!s) return; // locked and not unlocked here: contents can't change
  s.plain = { ...s.plain, ...content };
  // Seal in order, so a slow earlier save never overwrites a newer one.
  s.saving = (s.saving || Promise.resolve()).then(async () => {
    store.updateTask(id, { locked: await seal(s) });
  });
  if (Object.keys(rest).length) store.updateTask(id, rest);
  return s.saving;
}
