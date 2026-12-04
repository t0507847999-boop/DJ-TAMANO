begin;

-- A NULL end time represents an event with no end-time limit.
-- DROP NOT NULL is safe whether the earlier migration was already applied or not.
alter table public.events alter column ends_at drop not null;
alter table public.contracts alter column ends_at drop not null;

commit;
