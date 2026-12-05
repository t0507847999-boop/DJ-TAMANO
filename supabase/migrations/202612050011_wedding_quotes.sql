begin;

create table public.crm_quotes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id),
  content jsonb not null check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 24000),
  state text not null default 'draft' check (state in ('draft', 'sent', 'accepted', 'converted')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  accepted_at timestamptz,
  contract_id uuid unique references public.contracts(id),
  check ((accepted_at is not null) = (state in ('accepted','converted'))),
  check ((contract_id is not null) = (state = 'converted'))
);
alter table public.crm_quotes enable row level security;
revoke all on public.crm_quotes from public, anon, authenticated, service_role;
grant select on public.crm_quotes to authenticated;
create policy crm_quotes_admin_read on public.crm_quotes for select to authenticated
  using ((select public.is_crm_admin()));

create table tamano_private.quote_links (
  quote_id uuid primary key references public.crm_quotes(id),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null
);
revoke all on tamano_private.quote_links from public, anon, authenticated, service_role;

create function public.crm_quote_change(p_action text, p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q public.crm_quotes;
  e public.events;
  cid uuid;
  amount integer;
  deposit_percent integer;
begin
  if public.is_crm_admin() is distinct from true then raise exception 'QUOTE_ACCESS'; end if;
  if p_id is not null then
    select * into q from public.crm_quotes where id = p_id for update;
    if not found then raise exception 'QUOTE_MISSING'; end if;
  end if;

  if p_action = 'save' then
    if p_id is not null and q.state not in ('draft','sent') then raise exception 'QUOTE_LOCKED'; end if;
    select * into e from public.events where id = (p_data->>'eventId')::uuid;
    if not found or e.kind <> 'חתונה' then raise exception 'QUOTE_INPUT'; end if;
    amount := (p_data->>'totalCents')::integer;
    deposit_percent := (p_data->>'depositPercent')::integer;
    if amount is null or amount not between 1 and 1000000000 or deposit_percent is null or
      deposit_percent not between 0 and 100 or
      coalesce(length(btrim(p_data->>'couple')),0) not between 1 and 254 or
      coalesce(length(btrim(p_data->>'customerPhone')),0) not between 1 and 254 or
      coalesce(length(btrim(p_data->>'venue')),0) not between 1 and 254 or p_data->>'date' is null then
      raise exception 'QUOTE_INPUT';
    end if;
    if p_id is null then
      insert into public.crm_quotes(event_id,content,created_by) values(e.id,p_data,auth.uid()) returning * into q;
    else
      delete from tamano_private.quote_links where quote_id = p_id;
      update public.crm_quotes set event_id=e.id,content=p_data,state='draft',updated_at=now()
        where id=p_id returning * into q;
    end if;
    return to_jsonb(q);
  end if;
  if p_id is null then raise exception 'QUOTE_MISSING'; end if;

  if p_action = 'issue' then
    if q.state not in ('draft','sent') then raise exception 'QUOTE_LOCKED'; end if;
    if coalesce(p_data->>'hash','') !~ '^[a-f0-9]{64}$' then raise exception 'QUOTE_INPUT'; end if;
    insert into tamano_private.quote_links(quote_id,token_hash,expires_at)
      values(p_id,p_data->>'hash',now()+interval '14 days')
      on conflict(quote_id) do update set token_hash=excluded.token_hash, expires_at=excluded.expires_at;
    update public.crm_quotes set state='sent',updated_at=now() where id=p_id;
    return jsonb_build_object('ok',true);
  end if;

  if p_action = 'convert' then
    if q.contract_id is not null then return jsonb_build_object('contractId',q.contract_id); end if;
    if q.state <> 'accepted' then raise exception 'QUOTE_NOT_ACCEPTED'; end if;
    select * into e from public.events where id=q.event_id;
    if not found or e.kind <> 'חתונה' then raise exception 'QUOTE_INPUT'; end if;
    amount := (q.content->>'totalCents')::integer;
    deposit_percent := (q.content->>'depositPercent')::integer;
    insert into public.contracts(event_id,names,phone,email,kind,event_date,venue,starts_at,ends_at,total,deposit)
      values(e.id,q.content->>'couple',q.content->>'customerPhone',coalesce(q.content->>'customerEmail',''),
        e.kind,(q.content->>'date')::date,q.content->>'venue',e.starts_at,null,
        amount,round(amount::numeric*deposit_percent/100)::integer)
      returning id into cid;
    update public.crm_quotes set state='converted',contract_id=cid,updated_at=now() where id=p_id;
    return jsonb_build_object('contractId',cid);
  end if;
  raise exception 'QUOTE_INPUT';
end $$;
revoke all on function public.crm_quote_change(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.crm_quote_change(text,uuid,jsonb) to authenticated;

create function public.crm_quote_public(p_hash text, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q public.crm_quotes;
  qid uuid;
  changed boolean := false;
begin
  select quote_id into qid from tamano_private.quote_links where token_hash=p_hash and expires_at>clock_timestamp();
  if not found then raise exception 'QUOTE_LINK'; end if;
  select * into q from public.crm_quotes where id=qid for update;
  if not found or q.state not in ('sent','accepted','converted') or not exists (
    select 1 from tamano_private.quote_links where quote_id=qid and token_hash=p_hash and expires_at>clock_timestamp()
  ) then raise exception 'QUOTE_LINK'; end if;
  if p_accept and q.state='sent' then
    update public.crm_quotes set state='accepted',accepted_at=now(),updated_at=now() where id=qid returning * into q;
    changed := true;
  end if;
  return jsonb_build_object('id',q.id,'state',q.state,'changed',changed,
    'content',q.content - array['customerEmail','customerPhone','customerPhoneIntl','eventId']);
end $$;
revoke all on function public.crm_quote_public(text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.crm_quote_public(text,boolean) to service_role;

create function public.crm_quote_push_allowed(p_actor uuid, p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from tamano_private.admins where user_id=p_actor)
    and exists (select 1 from public.crm_quotes where id=p_id and accepted_at is not null);
$$;
revoke all on function public.crm_quote_push_allowed(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.crm_quote_push_allowed(uuid,uuid) to service_role;

commit;
