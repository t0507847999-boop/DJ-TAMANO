begin;

alter table public.payments
  alter column contract_id drop not null,
  add column customer_id uuid references public.customers(id),
  add column notes text check (length(notes) <= 2000),
  add constraint payment_one_target check (num_nonnulls(customer_id, contract_id) = 1);
create index payments_customer_id_idx on public.payments(customer_id) where customer_id is not null;

-- Preserve the original contract validator and the existing RLS and column grants.
drop trigger check_payment on public.payments;
create trigger check_payment before insert on public.payments
  for each row when (new.contract_id is not null) execute function tamano_private.check_payment();

create function public.crm_record_targeted_payment(
  p_request uuid, p_contract uuid, p_customer uuid, p_notes text, p_kind text, p_amount integer, p_date date, p_method text, p_reference text,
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
    if row(payment.customer_id, payment.notes, payment.contract_id, payment.kind, payment.amount, payment.received_on, details.method, details.reference,
      details.cheque_number, details.cheque_bank, details.cheque_due)
      is distinct from row(p_customer, p_notes, p_contract, p_kind, p_amount, p_date, p_method, p_reference,
        input_cheque_number, input_cheque_bank, input_cheque_due)
      then raise exception 'PAYMENT_REQUEST_CONFLICT'; end if;
    return payment.id;
  end if;
  if num_nonnulls(p_customer, p_contract) <> 1 then raise exception 'PAYMENT_TARGET'; end if;
  if p_customer is not null then
    perform 1 from public.customers where id = p_customer for update;
    if not found or exists (select 1 from public.crm_recycled_customers where id = p_customer)
      then raise exception 'RECYCLE_LOCK'; end if;
  else
    perform 1 from public.contracts where id = p_contract for update;
  end if;
  if p_reference is null and exists (
    select 1 from public.payments p left join public.crm_payment_details d on d.payment_id = p.id
    where (p.contract_id = p_contract or p.customer_id = p_customer) and p.kind = p_kind and p.amount = p_amount and p.received_on = p_date
      and (coalesce(d.method, 'unknown') in (p_method, 'unknown') or p_method = 'unknown')
      and (p_method <> 'cheque' or d.cheque_number is null or
        row(d.cheque_number, d.cheque_bank, d.cheque_due) =
          row(input_cheque_number, input_cheque_bank, input_cheque_due))
  ) then raise exception 'PAYMENT_POSSIBLE_DUPLICATE'; end if;
  insert into public.payments(customer_id, notes, contract_id, kind, amount, received_on)
    values (p_customer, p_notes, p_contract, p_kind, p_amount, p_date) returning * into payment;
  insert into public.crm_payment_details(payment_id, request_id, method, reference, cheque_number, cheque_bank, cheque_due)
    values (payment.id, p_request, p_method, p_reference, input_cheque_number, input_cheque_bank, input_cheque_due);
  return payment.id;
end;
$$;
revoke all on function public.crm_record_targeted_payment(uuid, uuid, uuid, text, text, integer, date, text, text, jsonb) from public, anon;
grant execute on function public.crm_record_targeted_payment(uuid, uuid, uuid, text, text, integer, date, text, text, jsonb) to authenticated;

commit;
