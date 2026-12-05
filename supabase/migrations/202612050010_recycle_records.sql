begin;

create table public.crm_recycled_events (
  id uuid primary key references public.events(id),
  recycled_at timestamptz not null default now()
);
create table public.crm_recycled_contracts (
  id uuid primary key references public.contracts(id),
  recycled_at timestamptz not null default now()
);
-- A consumed token is immutable history and cannot carry revoked_at under
-- the original constraint. Keep its revocation separately, even after restore.
create table tamano_private.recycled_signing_links (
  token_id uuid primary key references tamano_private.signing_tokens(id)
);
revoke all on tamano_private.recycled_signing_links from public, anon, authenticated, service_role;
alter table public.crm_recycled_events enable row level security;
alter table public.crm_recycled_contracts enable row level security;
revoke all on public.crm_recycled_events, public.crm_recycled_contracts from public, anon, authenticated, service_role;
grant select on public.crm_recycled_events, public.crm_recycled_contracts to authenticated;
create policy crm_recycled_events_read on public.crm_recycled_events for select to authenticated
  using ((select public.is_crm_admin()));
create policy crm_recycled_contracts_read on public.crm_recycled_contracts for select to authenticated
  using ((select public.is_crm_admin()));

create function public.crm_recycle_record(p_kind text, p_id uuid, p_restore boolean, p_allow_links boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  changed boolean;
begin
  if public.is_crm_admin() is distinct from true then raise exception 'RECYCLE_ACCESS'; end if;
  if p_kind = 'events' then
    perform 1 from public.events where id = p_id for update;
    if not found then return 'missing'; end if;
    if p_restore then
      delete from public.crm_recycled_events where id = p_id;
    else
      if p_allow_links is distinct from true and
        exists (select 1 from public.contracts where event_id = p_id) then
        return 'linked';
      end if;
      insert into public.crm_recycled_events(id) values (p_id) on conflict do nothing;
    end if;
    changed := found;
  elsif p_kind = 'contracts' then
    perform 1 from public.contracts where id = p_id for update;
    if not found then return 'missing'; end if;
    if p_restore then
      delete from public.crm_recycled_contracts where id = p_id;
      changed := found;
    else
      insert into public.crm_recycled_contracts(id) values (p_id) on conflict do nothing;
      changed := found;
      insert into tamano_private.recycled_signing_links(token_id)
        select id from tamano_private.signing_tokens where contract_id = p_id and consumed_at is not null
        on conflict do nothing;
      update tamano_private.signing_tokens set revoked_at = clock_timestamp()
        where contract_id = p_id and revoked_at is null and consumed_at is null;
    end if;
  else
    return 'missing';
  end if;
  if changed then
    insert into public.audit_logs(actor_id,entity,entity_id,action)
      values (auth.uid(),p_kind,p_id,case when p_restore then 'restore' else 'recycle' end);
  end if;
  return 'ok';
end $$;
revoke all on function public.crm_recycle_record(text,uuid,boolean,boolean) from public, anon, authenticated, service_role;
grant execute on function public.crm_recycle_record(text,uuid,boolean,boolean) to authenticated;

-- Preserve the existing signing implementation, but serialize its authorization
-- against the same contract row lock used by recycle and restore.
alter function public.tamano_signing(text,jsonb) set schema tamano_private;
revoke all on function tamano_private.tamano_signing(text,jsonb) from public, anon, authenticated, service_role;
create function public.tamano_signing(p_action text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cid uuid;
  signing_token_id uuid;
begin
  if p_action in ('lookup', 'accept') then
    select contract_id, id into cid, signing_token_id from tamano_private.signing_tokens
      where token_hash = decode(coalesce(p->>'hash',''),'hex');
  else
    cid := nullif(p->>'contract','')::uuid;
  end if;
  perform 1 from public.contracts where id = cid for update;
  if not found or exists (select 1 from public.crm_recycled_contracts where id = cid)
    or exists (select 1 from tamano_private.recycled_signing_links where token_id = signing_token_id) then
    raise exception 'SIGN_ACCESS';
  end if;
  return tamano_private.tamano_signing(p_action, p);
end $$;
revoke all on function public.tamano_signing(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.tamano_signing(text,jsonb) to service_role;

create function tamano_private.check_recycled_record()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'events' then
    if exists (select 1 from public.crm_recycled_events where id = new.id) then raise exception 'RECYCLE_LOCK'; end if;
  elsif tg_table_name = 'contracts' then
    if tg_op = 'UPDATE' then
      if exists (select 1 from public.crm_recycled_contracts where id = new.id) then raise exception 'RECYCLE_LOCK'; end if;
      if new.event_id is not distinct from old.event_id then return new; end if;
    end if;
    perform 1 from public.events where id = new.event_id for key share;
    if exists (select 1 from public.crm_recycled_events where id = new.event_id) then raise exception 'RECYCLE_LOCK'; end if;
  else
    perform 1 from public.contracts where id = new.contract_id for update;
    if exists (select 1 from public.crm_recycled_contracts where id = new.contract_id) then raise exception 'RECYCLE_LOCK'; end if;
  end if;
  return new;
end $$;
revoke all on function tamano_private.check_recycled_record() from public, anon, authenticated, service_role;
create trigger check_recycled_event before update on public.events
  for each row execute function tamano_private.check_recycled_record();
create trigger check_recycled_contract before insert or update on public.contracts
  for each row execute function tamano_private.check_recycled_record();
create trigger check_recycled_payment before insert on public.payments
  for each row execute function tamano_private.check_recycled_record();

commit;
