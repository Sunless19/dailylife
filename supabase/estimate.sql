-- Time estimates. Run once in the SQL Editor (safe to re-run).
-- Grain: tasks = one row per task. Adds one nullable column; existing rows are unchanged.
-- tasks.estimate_min = how long the task should take, in minutes (null = not set).

alter table public.tasks add column if not exists estimate_min integer
  check (estimate_min is null or estimate_min > 0);
