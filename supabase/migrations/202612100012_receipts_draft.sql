-- Draft schema only. No starting number, allocation function, or issuance grants.
begin;
create table tamano_private.receipt_numbering (
  singleton boolean primary key default true check (singleton),
  next_number bigint not null check (next_number > 0),
  confirmed_at timestamptz not null,
  confirmed_by uuid not null
);

create table public.crm_receipts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id),
  event_id uuid references public.events(id),
  contract_id uuid references public.contracts(id),
  receipt_number bigint unique check (receipt_number > 0),
  document_kind text not null default 'receipt'
    check (document_kind in ('receipt','reversal','correction')),
  original_id uuid references public.crm_receipts(id),
  created_at timestamptz not null default now(),
  created_by uuid not null,
  issued_at timestamptz,
  issued_by uuid,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  total_minor bigint check (total_minor > 0),
  signed_pdf_path text unique,
  signed_pdf_sha256 text check (signed_pdf_sha256 ~ '^[0-9a-f]{64}$'),
  check ((document_kind = 'receipt') = (original_id is null)),
  check (original_id is distinct from id),
  check (
    (receipt_number is null and issued_at is null and issued_by is null
      and signed_pdf_path is null and signed_pdf_sha256 is null) or
    (receipt_number is not null and issued_at is not null and issued_by is not null
      and signed_pdf_path is not null and signed_pdf_sha256 is not null and total_minor is not null)
  )
);

create table tamano_private.receipt_payment_links (
  payment_id uuid primary key references public.payments(id),
  receipt_id uuid not null references public.crm_receipts(id)
);

create table tamano_private.receipt_audit (
  id bigint generated always as identity primary key,
  receipt_id uuid not null references public.crm_receipts(id),
  actor_id uuid not null,
  action text not null check (action in ('draft_created','draft_updated','issued','reversal_issued','correction_issued')),
  recorded_at timestamptz not null default now()
);

create function tamano_private.prevent_receipt_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'receipt_audit' then
    raise exception 'Receipt audit entries are immutable';
  end if;
  if old.issued_at is not null then
    raise exception 'Issued receipts are immutable';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger lock_issued_receipts before update or delete on public.crm_receipts
  for each row execute function tamano_private.prevent_receipt_change();
create trigger lock_receipt_audit before update or delete on tamano_private.receipt_audit
  for each row execute function tamano_private.prevent_receipt_change();

alter table public.crm_receipts enable row level security;
alter table tamano_private.receipt_numbering enable row level security;
alter table tamano_private.receipt_payment_links enable row level security;
alter table tamano_private.receipt_audit enable row level security;
revoke all on public.crm_receipts, tamano_private.receipt_numbering,
  tamano_private.receipt_payment_links, tamano_private.receipt_audit
  from public, anon, authenticated, service_role;
grant select on public.crm_receipts to authenticated;
create policy crm_receipts_admin_read on public.crm_receipts for select to authenticated
  using ((select public.is_crm_admin()));

commit;
