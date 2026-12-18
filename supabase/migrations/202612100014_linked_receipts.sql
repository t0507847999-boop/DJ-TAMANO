begin;

-- Existing payments remain the sole source of received amounts and contract balances.
create table public.crm_payment_details (
  payment_id uuid primary key references public.payments(id),
  request_id uuid not null unique,
  method text not null check (method in ('cash','transfer','cheque','card','bit','paybox','unknown')),
  reference text check (length(reference) between 1 and 100),
  cheque_number text check (length(cheque_number) between 1 and 30),
  cheque_bank text check (length(cheque_bank) between 1 and 100),
  cheque_due date,
  check ((method = 'cheque' and cheque_number is not null and cheque_bank is not null and cheque_due is not null)
    or (method <> 'cheque' and cheque_number is null and cheque_bank is null and cheque_due is null)),
  unique (method, reference)
);
alter table public.crm_payment_details enable row level security;
revoke all on public.crm_payment_details from public, anon, authenticated, service_role;
grant select on public.crm_payment_details to authenticated;
create policy payment_details_admin_read on public.crm_payment_details for select to authenticated
  using ((select public.is_crm_admin()));

create function public.crm_record_payment_once(
  p_request uuid, p_contract uuid, p_kind text, p_amount integer, p_date date, p_method text, p_reference text,
  p_cheque jsonb default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  payment public.payments;
  details public.crm_payment_details;
  input_cheque_number text := nullif(btrim(p_cheque->>'number'), '');
  input_cheque_bank text := nullif(btrim(p_cheque->>'bank'), '');
  input_cheque_due date := (p_cheque->>'due')::date;
begin
  if public.is_crm_admin() is distinct from true then raise exception 'RECEIPT_ACCESS'; end if;
  if p_request is null then raise exception 'PAYMENT_REQUEST_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended('crm-payment:' || p_request::text, 0));
  select * into details from public.crm_payment_details where request_id = p_request;
  if found then
    select * into payment from public.payments where id = details.payment_id;
    if row(payment.contract_id, payment.kind, payment.amount, payment.received_on, details.method, details.reference,
      details.cheque_number, details.cheque_bank, details.cheque_due)
      is distinct from row(p_contract, p_kind, p_amount, p_date, p_method, p_reference,
        input_cheque_number, input_cheque_bank, input_cheque_due)
      then raise exception 'PAYMENT_REQUEST_CONFLICT'; end if;
    return payment.id;
  end if;
  -- Serialize new payments under the same contract before testing for repeats.
  perform 1 from public.contracts where id = p_contract for update;
  if p_reference is null and exists (
    select 1 from public.payments p left join public.crm_payment_details d on d.payment_id = p.id
    where p.contract_id = p_contract and p.kind = p_kind and p.amount = p_amount and p.received_on = p_date
      and (coalesce(d.method, 'unknown') in (p_method, 'unknown') or p_method = 'unknown')
      and (p_method <> 'cheque' or d.cheque_number is null or
        row(d.cheque_number, d.cheque_bank, d.cheque_due) =
          row(input_cheque_number, input_cheque_bank, input_cheque_due))
  ) then raise exception 'PAYMENT_POSSIBLE_DUPLICATE'; end if;
  insert into public.payments(contract_id, kind, amount, received_on)
    values (p_contract, p_kind, p_amount, p_date) returning * into payment;
  insert into public.crm_payment_details(payment_id, request_id, method, reference, cheque_number, cheque_bank, cheque_due)
    values (payment.id, p_request, p_method, p_reference, input_cheque_number, input_cheque_bank, input_cheque_due);
  return payment.id;
end;
$$;
revoke all on function public.crm_record_payment_once(uuid, uuid, text, integer, date, text, text, jsonb) from public, anon;
grant execute on function public.crm_record_payment_once(uuid, uuid, text, integer, date, text, text, jsonb) to authenticated;

create function public.crm_prepare_payments_receipt(p_payments uuid[], p_address text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  agreement public.contracts;
  event public.events;
  customer public.customers;
  receipt_id uuid;
  actor uuid := auth.uid();
  payment_count integer;
  contract_count integer;
  linked_count integer;
  receipt_count integer;
  contract_id uuid;
  received date;
  payment_kind text;
  total bigint;
  items jsonb;
begin
  if public.is_crm_admin() is distinct from true or actor is null then raise exception 'RECEIPT_ACCESS'; end if;
  if coalesce(cardinality(p_payments), 0) not between 1 and 6 then raise exception 'RECEIPT_PAYMENT_MISSING'; end if;
  perform 1 from public.payments p where p.id = any(p_payments) order by p.id for update;
  select count(*), count(distinct p.contract_id), min(p.contract_id::text)::uuid, max(p.received_on),
    case when count(distinct p.kind) = 1 then min(p.kind) else 'partial' end, sum(p.amount),
    jsonb_agg(jsonb_build_object('minor', p.amount, 'receivedOn', p.received_on,
      'method', coalesce(d.method, 'unknown'), 'reference', d.reference, 'chequeNumber', d.cheque_number,
      'bank', d.cheque_bank, 'chequeDue', d.cheque_due) order by p.received_on, p.id)
  into payment_count, contract_count, contract_id, received, payment_kind, total, items
  from public.payments p left join public.crm_payment_details d on d.payment_id = p.id
  where p.id = any(p_payments);
  if payment_count <> cardinality(p_payments) then raise exception 'RECEIPT_PAYMENT_MISSING'; end if;
  if contract_count <> 1 then raise exception 'RECEIPT_PAYMENT_CONTRACT'; end if;
  select count(*), count(distinct l.receipt_id), min(l.receipt_id::text)::uuid
    into linked_count, receipt_count, receipt_id
    from tamano_private.receipt_payment_links l where l.payment_id = any(p_payments);
  if linked_count = payment_count and receipt_count = 1 then return receipt_id; end if;
  if linked_count <> 0 then raise exception 'RECEIPT_PAYMENT_LINKED'; end if;
  select * into strict agreement from public.contracts where id = contract_id;
  select * into strict event from public.events where id = agreement.event_id;
  select * into strict customer from public.customers where id = event.customer_id;
  insert into public.crm_receipts(customer_id, event_id, contract_id, created_by, snapshot, total_minor)
    values (customer.id, event.id, agreement.id, actor,
      jsonb_build_object('customer', customer.names, 'address', coalesce(left(btrim(p_address), 180), ''),
        'eventDate', event.event_date, 'venue', event.venue, 'eventKind', event.kind,
        'date', received, 'kind', payment_kind, 'payments', items),
      total) returning id into receipt_id;
  insert into tamano_private.receipt_payment_links(payment_id, receipt_id)
    select p.id, receipt_id from public.payments p where p.id = any(p_payments);
  insert into tamano_private.receipt_audit(receipt_id, actor_id, action) values (receipt_id, actor, 'draft_created');
  return receipt_id;
end;
$$;
revoke all on function public.crm_prepare_payments_receipt(uuid[], text) from public, anon;
grant execute on function public.crm_prepare_payments_receipt(uuid[], text) to authenticated;

create function public.crm_prepare_payment_receipt(p_payment uuid, p_address text default null)
returns uuid language sql set search_path = '' as $$
  select public.crm_prepare_payments_receipt(array[p_payment], p_address);
$$;
revoke all on function public.crm_prepare_payment_receipt(uuid, text) from public, anon;
grant execute on function public.crm_prepare_payment_receipt(uuid, text) to authenticated;

create unique index receipt_adjustment_per_original on public.crm_receipts(original_id, document_kind)
  where original_id is not null;

create function public.crm_prepare_receipt_adjustment(p_original uuid, p_kind text, p_reason text, p_address text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  original public.crm_receipts;
  draft_id uuid;
  actor uuid := auth.uid();
  content jsonb;
begin
  if public.is_crm_admin() is distinct from true or actor is null then raise exception 'RECEIPT_ACCESS'; end if;
  if p_kind is null or p_kind not in ('reversal','correction') or
     coalesce(length(btrim(p_reason)), 0) not between 3 and 250 then raise exception 'RECEIPT_ADJUSTMENT_INPUT'; end if;
  select * into original from public.crm_receipts where id = p_original for update;
  if not found or original.issued_at is null or original.document_kind = 'reversal'
    then raise exception 'RECEIPT_ADJUSTMENT_INPUT'; end if;
  select id into draft_id from public.crm_receipts where original_id = p_original and document_kind = p_kind;
  if found then return draft_id; end if;
  if p_kind = 'correction' and not exists (
    select 1 from public.crm_receipts where original_id = p_original and document_kind = 'reversal'
  ) then raise exception 'RECEIPT_REVERSAL_REQUIRED'; end if;
  content := original.snapshot || jsonb_build_object('reason', btrim(p_reason),
    'originalNumber', original.receipt_number);
  if p_kind = 'correction' and p_address is not null then
    content := content || jsonb_build_object('address', left(btrim(p_address), 180));
  end if;
  insert into public.crm_receipts(customer_id, event_id, contract_id, document_kind, original_id, created_by, snapshot, total_minor)
    values (original.customer_id, original.event_id, original.contract_id, p_kind, p_original, actor, content, original.total_minor)
    returning id into draft_id;
  insert into tamano_private.receipt_audit(receipt_id, actor_id, action) values (draft_id, actor, 'draft_created');
  return draft_id;
end;
$$;
revoke all on function public.crm_prepare_receipt_adjustment(uuid, text, text, text) from public, anon;
grant execute on function public.crm_prepare_receipt_adjustment(uuid, text, text, text) to authenticated;

-- Originals and audit data reside in the database backup scope, with no UPDATE/DELETE grant.
create table tamano_private.receipt_originals (
  receipt_id uuid primary key references public.crm_receipts(id),
  pdf bytea not null check (octet_length(pdf) between 5 and 4000000),
  sha256 text generated always as (encode(sha256(pdf), 'hex')) stored
);
alter table tamano_private.receipt_originals enable row level security;
revoke all on tamano_private.receipt_originals from public, anon, authenticated, service_role;
create trigger lock_receipt_original before update or delete on tamano_private.receipt_originals
  for each row execute function tamano_private.reject_history_change();

create function public.crm_read_receipt_original(p_id uuid)
returns text language sql security definer set search_path = '' as $$
  select encode(o.pdf, 'base64') from tamano_private.receipt_originals o
  join public.crm_receipts r on r.id = o.receipt_id
  where o.receipt_id = p_id and public.is_crm_admin() and r.issued_at is not null
    and o.sha256 = r.signed_pdf_sha256;
$$;
revoke all on function public.crm_read_receipt_original(uuid) from public, anon;
grant execute on function public.crm_read_receipt_original(uuid) to authenticated;

-- The official numbering table deliberately remains empty. No callable issuance
-- entry point is installed by this migration.
commit;
