begin;

create schema tamano_private;
revoke all on schema tamano_private from public, anon, authenticated;

create table tamano_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table tamano_private.admins enable row level security;

create function public.is_crm_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
    and exists (select 1 from tamano_private.admins where user_id = auth.uid());
$$;
revoke all on function public.is_crm_admin() from public, anon, authenticated;
grant execute on function public.is_crm_admin() to authenticated;

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  names text not null check (length(btrim(names)) > 0),
  phone text not null,
  email text not null,
  created_at timestamptz not null default now()
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  kind text not null,
  event_date date not null,
  venue text not null check (length(btrim(venue)) > 0),
  starts_at time not null,
  ends_at time not null,
  status text not null,
  created_at timestamptz not null default now()
);
create index on public.events (customer_id);

create table public.contract_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  version integer not null check (version > 0),
  pdf_path text not null unique,
  pdf_sha256 text not null check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (code, version)
);

create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  contract_number bigint generated always as identity unique,
  event_id uuid not null references public.events(id),
  template_id uuid references public.contract_templates(id),
  agreement_date date not null default current_date,
  version integer not null default 1,
  names text not null check (length(btrim(names)) > 0),
  phone text not null,
  email text not null,
  kind text not null,
  event_date date not null,
  venue text not null check (length(btrim(venue)) > 0),
  starts_at time not null,
  ends_at time not null,
  total integer not null check (total > 0),
  deposit integer not null check (deposit between 0 and total),
  terms text not null check (length(btrim(terms)) > 0),
  notes text not null default '',
  signed_at timestamptz,
  signed_pdf_path text unique,
  signed_pdf_sha256 text check (signed_pdf_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  check ((signed_at is null and signed_pdf_path is null and signed_pdf_sha256 is null)
      or (signed_at is not null and template_id is not null
          and signed_pdf_path is not null and signed_pdf_sha256 is not null))
);
create index on public.contracts (event_id);

create table public.contract_signatures (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.contracts(id),
  contract_version integer not null check (contract_version > 0),
  signer_user_id uuid not null references auth.users(id),
  signer_name text not null check (length(btrim(signer_name)) > 0),
  signer_role text not null check (signer_role in ('customer', 'supplier')),
  approved_pdf_sha256 text not null check (approved_pdf_sha256 ~ '^[0-9a-f]{64}$'),
  consent_text text not null check (length(btrim(consent_text)) > 0),
  signed_at timestamptz not null default now(),
  unique (contract_id, contract_version, signer_role)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.contracts(id),
  kind text not null check (kind in ('deposit', 'balance')),
  amount integer not null check (amount > 0),
  received_on date not null,
  created_at timestamptz not null default now()
);
create index on public.payments (contract_id);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  entity text not null,
  entity_id uuid not null,
  action text not null,
  created_at timestamptz not null default now()
);

do $$
declare relation text;
begin
  foreach relation in array array['customers','events','contracts','contract_templates',
      'contract_signatures','payments','audit_logs'] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on table public.%I from public, anon, authenticated', relation);
    execute format('grant select on table public.%I to authenticated', relation);
    execute format('create policy crm_read on public.%I for select to authenticated using ((select public.is_crm_admin()))', relation);
  end loop;
  foreach relation in array array['customers','events','contracts','payments'] loop
    execute format('create policy crm_insert on public.%I for insert to authenticated with check ((select public.is_crm_admin()))', relation);
  end loop;
  foreach relation in array array['customers','events','contracts'] loop
    execute format('create policy crm_update on public.%I for update to authenticated using ((select public.is_crm_admin())) with check ((select public.is_crm_admin()))', relation);
  end loop;
end $$;

grant insert (names, phone, email), update (names, phone, email) on public.customers to authenticated;
grant insert (customer_id, kind, event_date, venue, starts_at, ends_at, status),
  update (customer_id, kind, event_date, venue, starts_at, ends_at, status) on public.events to authenticated;
grant insert (event_id, names, phone, email, kind, event_date, venue, starts_at, ends_at, total, deposit, terms, notes),
  update (event_id, names, phone, email, kind, event_date, venue, starts_at, ends_at, total, deposit, terms, notes)
  on public.contracts to authenticated;
grant insert (contract_id, kind, amount, received_on) on public.payments to authenticated;

create function tamano_private.check_contract_change()
returns trigger language plpgsql set search_path = '' as $$
declare paid bigint; deposit_paid bigint;
begin
  if old.signed_at is not null then raise exception 'Signed contract is immutable'; end if;
  if tg_op = 'DELETE' then return old; end if;
  select coalesce(sum(amount), 0), coalesce(sum(amount) filter (where kind = 'deposit'), 0)
    into paid, deposit_paid from public.payments where contract_id = old.id;
  if new.total < paid or new.deposit < deposit_paid then
    raise exception 'Contract amounts cannot be less than payments received';
  end if;
  new.version := old.version + 1;
  return new;
end $$;

create trigger check_contract_change before update or delete on public.contracts
for each row execute function tamano_private.check_contract_change();

create function tamano_private.check_payment()
returns trigger language plpgsql set search_path = '' as $$
declare agreement public.contracts; paid bigint; deposit_paid bigint;
begin
  select * into agreement from public.contracts where id = new.contract_id for update;
  if not found then raise exception 'Contract is unavailable'; end if;
  select coalesce(sum(amount), 0), coalesce(sum(amount) filter (where kind = 'deposit'), 0)
    into paid, deposit_paid from public.payments where contract_id = new.contract_id;
  if new.amount > agreement.total - paid
      or (new.kind = 'deposit' and new.amount > agreement.deposit - deposit_paid) then
    raise exception 'Payment exceeds the outstanding balance or deposit';
  end if;
  return new;
end $$;

create trigger check_payment before insert on public.payments
for each row execute function tamano_private.check_payment();

create function tamano_private.reject_history_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Contract history is immutable';
end $$;

create trigger lock_template before update or delete on public.contract_templates
for each row execute function tamano_private.reject_history_change();
create trigger lock_signature before update or delete on public.contract_signatures
for each row execute function tamano_private.reject_history_change();

create function tamano_private.audit_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_logs (actor_id, entity, entity_id, action)
    values (auth.uid(), tg_table_name, case when tg_op = 'DELETE' then old.id else new.id end, tg_op);
  return null;
end $$;

revoke all on all functions in schema tamano_private from public, anon, authenticated;

do $$
declare relation text;
begin
  foreach relation in array array['customers','events','contracts','contract_templates','contract_signatures','payments'] loop
    execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function tamano_private.audit_change()', relation);
  end loop;
end $$;

commit;

