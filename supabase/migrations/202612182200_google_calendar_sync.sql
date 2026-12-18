begin;

alter table public.events
  add column if not exists google_event_id text check (google_event_id is null or length(google_event_id) <= 512),
  add column if not exists google_event_link text check (google_event_link is null or length(google_event_link) <= 1024),
  add column if not exists google_sync_status text check (google_sync_status is null or google_sync_status in ('synced', 'pending')),
  add column if not exists google_synced_at timestamptz;

grant update (google_event_id, google_event_link, google_sync_status, google_synced_at)
  on public.events to authenticated;

commit;
