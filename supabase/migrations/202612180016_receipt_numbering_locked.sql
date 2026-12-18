begin;
alter table tamano_private.receipt_numbering
  add column issuance_enabled boolean not null default false;
do $$
begin
  if (select count(*) from tamano_private.admins) <> 1
     or exists (select 1 from public.crm_receipts where receipt_number is not null)
     or exists (select 1 from tamano_private.receipt_numbering)
  then raise exception 'Unexpected initial numbering state'; end if;
end $$;
insert into tamano_private.receipt_numbering(next_number, confirmed_at, confirmed_by)
select 201, clock_timestamp(), user_id from tamano_private.admins;

create function tamano_private.check_receipt_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.receipt_number is not null and not exists (
    select 1 from tamano_private.receipt_numbering
    where singleton and issuance_enabled and next_number = new.receipt_number for update
  ) then raise exception 'RECEIPT_ISSUANCE_DISABLED'; end if;
  return new;
end $$;
revoke all on function tamano_private.check_receipt_number() from public, anon, authenticated, service_role;
create trigger check_receipt_number before insert or update of receipt_number on public.crm_receipts
for each row execute function tamano_private.check_receipt_number();

create or replace function tamano_private.commit_receipt_original(
  p_receipt uuid, p_expected_number bigint, p_actor uuid, p_pdf bytea,
  p_pdf_sha256 text, p_certificate_sha256 text
) returns bigint language plpgsql set search_path = '' as $$
declare
  draft public.crm_receipts;
  assigned_number bigint;
begin
  select * into draft from public.crm_receipts where id = p_receipt for update;
  if not found then raise exception 'RECEIPT_MISSING'; end if;
  if draft.issued_at is not null then
    if draft.signed_pdf_sha256 = p_pdf_sha256 and draft.receipt_number = p_expected_number
      then return draft.receipt_number; end if;
    raise exception 'RECEIPT_ALREADY_ISSUED';
  end if;
  select next_number into assigned_number from tamano_private.receipt_numbering where singleton and issuance_enabled for update;
  if not found then raise exception 'RECEIPT_ISSUANCE_DISABLED'; end if;
  if assigned_number is distinct from p_expected_number then raise exception 'RECEIPT_NUMBER_CHANGED'; end if;
  if not exists (select 1 from tamano_private.admins where user_id = p_actor)
    or draft.total_minor is null or coalesce(octet_length(p_pdf), 0) not between 5 and 4000000
    or substring(p_pdf from 1 for 5) <> convert_to('%PDF-', 'UTF8')
    or p_pdf_sha256 is distinct from encode(sha256(p_pdf), 'hex')
    or not coalesce(p_certificate_sha256 ~ '^[a-f0-9]{64}$', false)
    then raise exception 'RECEIPT_ORIGINAL_INVALID'; end if;
  if draft.document_kind = 'receipt' and not exists (
    select 1 from tamano_private.receipt_payment_links where receipt_id = draft.id
  ) then raise exception 'RECEIPT_PAYMENT_MISSING'; end if;
  if draft.document_kind = 'correction' and not exists (
    select 1 from public.crm_receipts where original_id = draft.original_id and document_kind = 'reversal'
      and issued_at is not null
  ) then raise exception 'RECEIPT_REVERSAL_REQUIRED'; end if;
  insert into tamano_private.receipt_originals(receipt_id, pdf, certificate_sha256)
    values (draft.id, p_pdf, p_certificate_sha256);
  update public.crm_receipts set receipt_number = assigned_number, issued_at = clock_timestamp(),
    issued_by = p_actor, signed_pdf_path = 'db:' || draft.id::text, signed_pdf_sha256 = p_pdf_sha256
    where id = draft.id;
  insert into tamano_private.receipt_audit(receipt_id, actor_id, action)
    values (draft.id, p_actor, case draft.document_kind
      when 'reversal' then 'reversal_issued' when 'correction' then 'correction_issued' else 'issued' end);
  update tamano_private.receipt_numbering set next_number = assigned_number + 1 where singleton;
  return assigned_number;
end;
$$;
revoke all on function tamano_private.commit_receipt_original(uuid, bigint, uuid, bytea, text, text)
  from public, anon, authenticated, service_role;

commit;
