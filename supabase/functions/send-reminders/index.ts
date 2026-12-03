// Supabase Edge Function: sends a Web Push for every reminder that has come due.
// Called every minute by pg_cron (see supabase/push.sql). JWT verification must be OFF for
// this function; it checks the x-cron-secret header against app_config instead.
//
// No secrets to configure: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by
// Supabase, the cron secret is created by push.sql, and the VAPID key pair is generated
// here on first run and stored in app_config (the app reads only the public half).

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
const SUBJECT = 'https://sunless19.github.io/dailylife/';

// Reminders older than this are skipped (e.g. after the project was paused) instead of
// arriving as a flood of stale notifications.
const MAX_LATE_MS = 6 * 3600 * 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function loadConfig() {
  const { data, error } = await db.from('app_config').select('key, value');
  if (error) throw error;
  const cfg = Object.fromEntries(data.map((r) => [r.key, r.value]));
  if (!cfg.vapid_public || !cfg.vapid_private) {
    const keys = webpush.generateVAPIDKeys();
    // ignoreDuplicates: if an overlapping run stored keys first, keep theirs.
    const { error: insErr } = await db.from('app_config').upsert([
      { key: 'vapid_public', value: keys.publicKey },
      { key: 'vapid_private', value: keys.privateKey },
    ], { onConflict: 'key', ignoreDuplicates: true });
    if (insErr) throw insErr;
    return loadConfig();
  }
  return cfg;
}

function dueText(due: string | null) {
  if (!due) return '';
  const d = new Date(`${due}T12:00:00Z`);
  return 'Due ' + d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

Deno.serve(async (req) => {
  let cfg: Record<string, string>;
  try { cfg = await loadConfig(); } catch (e) { return json({ error: (e as Error).message }, 500); }
  if (!cfg.cron_secret || req.headers.get('x-cron-secret') !== cfg.cron_secret) {
    return json({ error: 'forbidden' }, 403);
  }
  webpush.setVapidDetails(SUBJECT, cfg.vapid_public, cfg.vapid_private);

  const now = Date.now();
  const { data: tasks, error } = await db
    .from('tasks')
    .select('id, user_id, title, notes, reminder_at, due_date')
    .lte('reminder_at', new Date(now).toISOString())
    .gt('reminder_at', new Date(now - MAX_LATE_MS).toISOString())
    .is('completed_at', null)
    .is('deleted_at', null);
  if (error) return json({ error: error.message }, 500);
  if (!tasks.length) return json({ tasks: 0, sent: 0 });

  const { data: logs, error: logErr } = await db
    .from('reminder_log')
    .select('task_id, reminder_at')
    .in('task_id', tasks.map((t) => t.id));
  if (logErr) return json({ error: logErr.message }, 500);
  const sentKeys = new Set(logs.map((l) => `${l.task_id}@${Date.parse(l.reminder_at)}`));
  const due = tasks.filter((t) => !sentKeys.has(`${t.id}@${Date.parse(t.reminder_at)}`));
  if (!due.length) return json({ tasks: 0, sent: 0 });

  const { data: subs, error: subErr } = await db
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .in('user_id', [...new Set(due.map((t) => t.user_id))]);
  if (subErr) return json({ error: subErr.message }, 500);

  let sent = 0;
  let failed = 0;
  for (const t of due) {
    // Claim the reminder first; if an overlapping run already claimed it, skip.
    const { error: claimErr } = await db.from('reminder_log').insert({ task_id: t.id, reminder_at: t.reminder_at });
    if (claimErr) continue;

    const body = [dueText(t.due_date), (t.notes || '').slice(0, 100)].filter(Boolean).join(' · ') || 'Reminder';
    const payload = JSON.stringify({ title: t.title || 'Reminder', body, taskId: t.id });

    for (const s of subs.filter((s) => s.user_id === t.user_id)) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 6 * 3600, urgency: 'high' },
        );
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          // The device unsubscribed or the app was removed; forget it.
          await db.from('push_subscriptions').delete().eq('id', s.id);
        } else {
          failed++;
          console.error('push failed', code, (e as Error).message);
        }
      }
    }
  }
  console.log(`reminders due=${due.length} sent=${sent} failed=${failed}`);
  return json({ tasks: due.length, sent, failed });
});
