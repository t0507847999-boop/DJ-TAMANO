begin;

-- Membership remains explicit. Existing allowlisted users keep their access.
alter table tamano_private.admins
  add column display_name text check (length(btrim(display_name)) between 1 and 120),
  add column created_at timestamptz not null default now();

-- Reserved for an independently authorized signing service. No client policies or grants.
create table tamano_private.signing_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  contract_id uuid not null references public.contracts(id),
  contract_version integer not null check (contract_version > 0),
  signer_user_id uuid not null references auth.users(id),
  approved_pdf_sha256 text not null check (approved_pdf_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default statement_timestamp(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  revoked_at timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '7 days'),
  check (consumed_at is null or consumed_at >= created_at and consumed_at < expires_at),
  check (revoked_at is null or revoked_at >= created_at),
  check (consumed_at is null or revoked_at is null)
);
alter table tamano_private.signing_tokens enable row level security;
revoke all on table tamano_private.signing_tokens from public, anon, authenticated;
create index on tamano_private.signing_tokens (contract_id, contract_version);

create trigger audit_signing_tokens after insert or update or delete on tamano_private.signing_tokens
for each row execute function tamano_private.audit_change();

-- The view uses the caller's permissions and the underlying tables' RLS.
create view public.contract_balances with (security_invoker = true) as
select c.id as contract_id, c.total, c.deposit as agreed_deposit,
  c.total - c.deposit as balance_after_agreed_deposit,
  coalesce(p.deposit_received, 0) as deposit_received,
  coalesce(p.total_received, 0) as total_received,
  c.total - coalesce(p.total_received, 0) as outstanding
from public.contracts c
left join (
  select contract_id, sum(amount) filter (where kind = 'deposit') as deposit_received,
    sum(amount) as total_received
  from public.payments
  group by contract_id
) p on p.contract_id = c.id;

revoke all on public.contract_balances from public, anon, authenticated;
grant select on public.contract_balances to authenticated;

-- Apply the existing PDF security boundaries to drafts as well as final documents.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tamano-contract-drafts', 'tamano-contract-drafts', false, 10485760, array['application/pdf']);

alter policy tamano_pdf_anon_boundary on storage.objects
using (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates', 'tamano-contract-drafts'))
with check (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates', 'tamano-contract-drafts'));

alter policy tamano_pdf_admin_boundary on storage.objects
using (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates', 'tamano-contract-drafts')
    or (select public.is_crm_admin()));

alter policy tamano_pdf_admin_read on storage.objects
using (bucket_id in ('tamano-signed-contracts', 'tamano-contract-templates', 'tamano-contract-drafts')
    and (select public.is_crm_admin()));

alter policy tamano_pdf_insert_boundary on storage.objects
with check (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates', 'tamano-contract-drafts'));

alter policy tamano_pdf_update_boundary on storage.objects
using (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates', 'tamano-contract-drafts'))
with check (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates', 'tamano-contract-drafts'));

alter policy tamano_pdf_delete_boundary on storage.objects
using (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates', 'tamano-contract-drafts'));

commit;

