-- Password-locked tasks. Run once in the SQL Editor (safe to re-run).
-- Grain: tasks = one row per task. Adds one nullable column; existing rows are unchanged.
--
-- tasks.locked holds the encrypted title/notes/steps/links (AES-GCM, key from the user's
-- password via PBKDF2). The password never reaches the database.
-- The trigger makes locked tasks non-deletable at the database level: a locked task can't be
-- hard-deleted or soft-deleted (deleted_at set) until the lock is removed in the app.

alter table public.tasks add column if not exists locked jsonb;

create or replace function public.protect_locked_tasks()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.locked is not null then
      raise exception 'Locked tasks cannot be deleted. Remove the lock first.';
    end if;
    return old;
  end if;
  if old.locked is not null and new.locked is not null
     and new.deleted_at is not null and old.deleted_at is null then
    raise exception 'Locked tasks cannot be deleted. Remove the lock first.';
  end if;
  return new;
end
$$;

drop trigger if exists protect_locked_tasks on public.tasks;
create trigger protect_locked_tasks
  before update or delete on public.tasks
  for each row execute function public.protect_locked_tasks();
