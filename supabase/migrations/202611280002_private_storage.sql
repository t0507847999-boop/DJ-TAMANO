begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('tamano-signed-contracts', 'tamano-signed-contracts', false, 10485760, array['application/pdf']),
  ('tamano-contract-templates', 'tamano-contract-templates', false, 10485760, array['application/pdf']);

-- Restrictive boundaries still apply if a project has a broad permissive Storage policy.
create policy tamano_pdf_anon_boundary on storage.objects as restrictive for all to anon
using (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates'))
with check (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates'));

create policy tamano_pdf_admin_boundary on storage.objects as restrictive for select to authenticated
using (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates') or (select public.is_crm_admin()));

create policy tamano_pdf_admin_read on storage.objects for select to authenticated
using (bucket_id in ('tamano-signed-contracts', 'tamano-contract-templates') and (select public.is_crm_admin()));

create policy tamano_pdf_insert_boundary on storage.objects as restrictive for insert to authenticated
with check (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates'));

create policy tamano_pdf_update_boundary on storage.objects as restrictive for update to authenticated
using (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates'))
with check (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates'));

create policy tamano_pdf_delete_boundary on storage.objects as restrictive for delete to authenticated
using (bucket_id not in ('tamano-signed-contracts', 'tamano-contract-templates'));

commit;

