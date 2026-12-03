-- Push reminders. Run AFTER schema.sql and after deploying the send-reminders function
-- (with JWT verification off). Safe to re-run.
-- The cron URL at the bottom points at this project (jeprlcdwqzlawgicpbct).
--
-- No secrets are typed anywhere: the cron secret is generated here, and the function
-- generates its own VAPID key pair on first run, both stored in app_config.
--
-- Grain: push_subscriptions = one row per device/browser (unique endpoint);
-- reminder_log = one row per (task, reminder time) already sent; app_config = one row per key.

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
drop policy if exists "own subscriptions" on public.push_subscriptions;
create policy "own subscriptions" on public.push_subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Server-only tables: RLS on with no policies = no access from the app, only the function.
create table if not exists public.reminder_log (
  task_id      uuid not null references public.tasks (id) on delete cascade,
  reminder_at  timestamptz not null,
  sent_at      timestamptz not null default now(),
  primary key (task_id, reminder_at)
);
alter table public.reminder_log enable row level security;

create table if not exists public.app_config (
  key    text primary key,
  value  text not null
);
alter table public.app_config enable row level security;

insert into public.app_config (key, value)
values ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

-- The app reads only the PUBLIC push key, through this function.
create or replace function public.vapid_public_key()
returns text language sql stable security definer set search_path = public as $$
  select value from public.app_config where key = 'vapid_public'
$$;
revoke all on function public.vapid_public_key() from public;
grant execute on function public.vapid_public_key() to anon, authenticated;

create index if not exists tasks_reminder_idx on public.tasks (reminder_at)
  where reminder_at is not null and completed_at is null and deleted_at is null;

-- Call the function every minute.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('dailylife-send-reminders')
where exists (select 1 from cron.job where jobname = 'dailylife-send-reminders');

select cron.schedule(
  'dailylife-send-reminders',
  '* * * * *',
  $$
  select net.http_post(
    url     := 'https://jeprlcdwqzlawgicpbct.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select value from public.app_config where key = 'cron_secret')
    ),
    body    := '{}'::jsonb
  );
  $$
);
