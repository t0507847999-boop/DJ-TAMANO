begin;
-- The existing CRM session gate is the sole route to these tables.
create table public.music_plans (
 id uuid primary key,
 event_id uuid references public.events(id),
 template_name text,
 content jsonb not null check (jsonb_typeof(content)='object' and jsonb_typeof(content->'stages')='array'),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default now(),
 recycled_at timestamptz,
 locked boolean not null default false,
 link_hash text unique,
 accepts boolean not null default false,
 check ((event_id is null) = (template_name is not null)),
 check (not accepts or (not locked and link_hash is not null)),
 check (link_hash is null or (event_id is not null and recycled_at is null))
);
create unique index music_one_active on public.music_plans(event_id) where recycled_at is null;
create unique index music_template_names on public.music_plans(lower(template_name)) where recycled_at is null;
create table public.music_requests (
 id uuid primary key default gen_random_uuid(),
 plan_id uuid not null references public.music_plans(id),
 created_at timestamptz not null default now(),
 message text not null check(length(message) between 1 and 2000),
 stage_id uuid,
 source_hash text not null, fingerprint text unique not null
);
create table public.music_files (
 id uuid primary key, plan_id uuid not null references public.music_plans(id),
 version integer not null, internal boolean not null, filename text not null,
 created_at timestamptz not null default now(), digest text not null,
 unique(plan_id,version,internal,digest)
);
create table public.music_settings (
 id boolean primary key default true check(id), days integer not null check(days between 0 and 365)
);
insert into public.music_settings(days) values(7);
alter table public.music_plans enable row level security;
alter table public.music_requests enable row level security;
alter table public.music_files enable row level security;
alter table public.music_settings enable row level security;
revoke all on public.music_plans,public.music_requests,public.music_files,public.music_settings from public,anon,authenticated,service_role;
grant select,insert,update on public.music_plans to service_role;
grant select,insert on public.music_files,public.music_requests to service_role;
grant select,update on public.music_settings to service_role;
create function public.music_push_allowed(p_actor uuid) returns boolean language sql security definer set search_path='' as $$
 select exists(select 1 from tamano_private.admins where user_id=p_actor)
$$;
revoke all on function public.music_push_allowed(uuid) from public,anon,authenticated;
grant execute on function public.music_push_allowed(uuid) to service_role;
create function public.music_guard_request() returns trigger language plpgsql set search_path='' as $$
begin
 perform 1 from public.music_plans where id=new.plan_id and link_hash=new.source_hash and accepts and not locked and recycled_at is null for update;
 if not found then raise exception 'music_closed'; end if;
 return new;
end $$;
create trigger music_guard before insert on public.music_requests for each row execute function public.music_guard_request();
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('tamano-music','tamano-music',false,20971520,array['application/pdf']);
create view public.music_events as
 select e.id,e.kind,e.event_date as date,e.venue,to_char(e.starts_at,'HH24:MI') as start,
 to_char(e.ends_at,'HH24:MI') as "end",c.names
 from public.events e join public.customers c on c.id=e.customer_id
 where not exists(select 1 from public.crm_recycled_events r where r.id=e.id)
 and not exists(select 1 from public.crm_recycled_customers r where r.id=c.id);
revoke all on public.music_events from public,anon,authenticated,service_role;
grant select on public.music_events to service_role;
commit;