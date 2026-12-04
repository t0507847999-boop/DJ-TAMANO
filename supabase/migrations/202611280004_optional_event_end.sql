begin;

-- NULL represents an event with an unlimited end time. Preserve existing times.
alter table public.events alter column ends_at drop not null;
alter table public.contracts alter column ends_at drop not null;

commit;
