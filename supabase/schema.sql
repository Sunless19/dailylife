-- DailyLife schema. Run once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- Grain: lists = one row per user-defined list; tasks = one row per task (a recurring
-- task's next occurrence is a new row). Deletes are soft (deleted_at) so they sync.

create table if not exists public.lists (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null,
  emoji       text,
  sort        double precision not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create table if not exists public.tasks (
  id            uuid primary key,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  list_id       uuid references public.lists (id) on delete set null,
  title         text not null,
  notes         text not null default '',
  links         jsonb not null default '[]'::jsonb,   -- [{url, label}]
  steps         jsonb not null default '[]'::jsonb,   -- [{id, title, done}]
  important     boolean not null default false,
  priority      smallint not null default 0,          -- 0 none, 1 low, 2 medium, 3 high
  due_date      date,
  reminder_at   timestamptz,
  recurrence    jsonb,                                -- {freq: daily|weekly|monthly|yearly, interval: n}
  my_day        date,                                 -- the day it was added to My Day
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

create index if not exists tasks_user_idx on public.tasks (user_id);
create index if not exists lists_user_idx on public.lists (user_id);

-- Row level security: each user sees and edits only their own rows.
alter table public.lists enable row level security;
alter table public.tasks enable row level security;

drop policy if exists "own lists" on public.lists;
create policy "own lists" on public.lists
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own tasks" on public.tasks;
create policy "own tasks" on public.tasks
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Realtime: push row changes to every open device.
alter publication supabase_realtime add table public.lists;
alter publication supabase_realtime add table public.tasks;
