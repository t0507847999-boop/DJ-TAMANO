begin;

create table tamano_private.whatsapp_contract_consents (
  contract_id uuid primary key references public.contracts(id),
  phone text not null,
  granted_at timestamptz not null default now(),
  wording_version text not null default 'signed-pdf-v1'
);

create table public.crm_whatsapp_deliveries (
  contract_id uuid primary key references public.contracts(id),
  status text not null check (status in
    ('no_consent','pending','preparing','sending','uncertain','accepted','sent','delivered','failed')),
  attempt uuid unique,
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  message_id text
);
alter table public.crm_whatsapp_deliveries enable row level security;
revoke all on public.crm_whatsapp_deliveries from public, anon, authenticated, service_role;
grant select (contract_id,status,sent_at,message_id,updated_at)
  on public.crm_whatsapp_deliveries to authenticated;
create policy whatsapp_admin_read on public.crm_whatsapp_deliveries for select
  to authenticated using ((select public.is_crm_admin()));
grant select, update on public.crm_whatsapp_deliveries to service_role;
create index crm_whatsapp_queue on public.crm_whatsapp_deliveries (status, updated_at);
create unique index crm_whatsapp_message on public.crm_whatsapp_deliveries (message_id);

-- Record the optional, versioned opt-in in the transaction that accepts the signature.
create function public.crm_accept_with_whatsapp(p jsonb, opted_in boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
begin
  result := public.tamano_signing('accept', p);
  if opted_in is true then
    insert into tamano_private.whatsapp_contract_consents(contract_id, phone)
      select t.contract_id, c.phone from tamano_private.signing_tokens t
      join public.contracts c on c.id = t.contract_id
      where t.token_hash = decode(p->>'hash','hex');
  end if;
  return result;
end;
$$;
revoke all on function public.crm_accept_with_whatsapp(jsonb,boolean) from public, anon, authenticated;
grant execute on function public.crm_accept_with_whatsapp(jsonb,boolean) to service_role;

-- The outbox is written in the same transaction as the final PDF reference.
create function tamano_private.queue_signed_whatsapp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.crm_whatsapp_deliveries(contract_id,status)
    values (new.id, case when exists (
      select 1 from tamano_private.whatsapp_contract_consents where contract_id = new.id and phone = new.phone
    ) then 'pending' else 'no_consent' end);
  return new;
end;
$$;
create trigger queue_signed_whatsapp after update of signed_at on public.contracts
  for each row when (old.signed_at is null and new.signed_at is not null)
  execute function tamano_private.queue_signed_whatsapp();

create function public.crm_claim_whatsapp(target_contract_id uuid, attempt_id uuid, retry boolean)
returns table (phone text, pdf_path text, pdf_hash text)
language sql security definer set search_path = '' as $$
  update public.crm_whatsapp_deliveries d
  set status = 'preparing', attempt = attempt_id, updated_at = now(),
      message_id = null, sent_at = null
  from public.contracts c, tamano_private.whatsapp_contract_consents consent
  where d.contract_id = target_contract_id and c.id = target_contract_id and consent.contract_id = target_contract_id
    and c.signed_at is not null and c.signed_pdf_path is not null and consent.phone = c.phone
    and (d.status = 'pending' or (retry and d.status = 'failed')
      or (d.status = 'preparing' and d.updated_at < now() - interval '2 minutes'))
  returning c.phone, c.signed_pdf_path, c.signed_pdf_sha256;
$$;
revoke all on function public.crm_claim_whatsapp(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.crm_claim_whatsapp(uuid,uuid,boolean) to service_role;

commit;
