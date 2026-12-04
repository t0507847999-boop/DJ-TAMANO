begin;

-- Retain legacy signatures and private archive references. Outstanding OTP links
-- must be reissued deliberately, and consumed OTP links cannot become bearer links.
update tamano_private.signing_tokens set revoked_at = clock_timestamp()
where consumed_at is null and revoked_at is null and signer_user_id is not null;

alter table tamano_private.signing_tokens alter column signer_user_id drop not null;
alter table public.contract_signatures alter column signer_user_id drop not null;
alter table public.contract_signatures add constraint supplier_requires_auth_user
  check (signer_role = 'customer' or signer_user_id is not null);

-- The service remains the only caller. Reuse the contract lock, one-use check,
-- PDF hash checks and supplier finalization from the original workflow.
create or replace function public.tamano_signing(p_action text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.contracts;
  t tamano_private.signing_tokens;
  cs public.contract_signatures;
  actor uuid := nullif(p->>'actor','')::uuid;
  cid uuid := nullif(p->>'contract','')::uuid;
  token bytea := decode(coalesce(p->>'hash',''),'hex');
  moment timestamptz;
begin
  if p_action in ('prepare','issue','revoke','cancel','supplier_info','finalize') then
    if not exists (select 1 from tamano_private.admins where user_id=actor) then raise exception 'SIGN_ACCESS'; end if;
  elsif p_action in ('lookup','accept') then
    select contract_id into cid from tamano_private.signing_tokens
      where token_hash=token and approved_pdf_path is not null and signer_user_id is null;
  else raise exception 'SIGN_ACCESS';
  end if;
  select * into c from public.contracts where id=cid for update;
  if not found then raise exception 'SIGN_ACCESS'; end if;
  moment := clock_timestamp();

  if p_action in ('lookup','accept') then
    select * into t from tamano_private.signing_tokens where contract_id=cid and token_hash=token;
    if not found or t.approved_pdf_path is null or t.revoked_at is not null or t.expires_at <= moment
      or c.signing_cancelled_at is not null
      or (c.signed_at is null and c.version<>t.contract_version)
      or (c.signed_at is not null and (t.consumed_at is null or c.version<>t.contract_version+1))
      then raise exception 'SIGN_ACCESS'; end if;
    if p_action='lookup' then
      return jsonb_build_object('email',lower(btrim(c.email)),'contract',c.id,
        'version',t.contract_version,'hash',t.approved_pdf_sha256,'path',t.approved_pdf_path,
        'consumed',t.consumed_at is not null,'signedPath',c.signed_pdf_path,'signedHash',c.signed_pdf_sha256,
        'names',c.names,'eventDate',c.event_date,'venue',c.venue,'total',c.total,'deposit',c.deposit);
    end if;
    if c.signed_at is not null or t.consumed_at is not null
      or p->>'approved' is distinct from t.approved_pdf_sha256 then raise exception 'SIGN_ACCESS'; end if;
    if p->>'consent' is distinct from 'קראתי את מלוא החוזה ואני מסכים/ה לתנאיו ולחתימה אלקטרונית.'
      or coalesce(length(btrim(p->>'name')),0) not between 2 and 120
      or jsonb_typeof(p->'ink') is distinct from 'array' then raise exception 'SIGN_INPUT'; end if;
    insert into public.contract_signatures
      (contract_id,contract_version,signer_user_id,signer_name,signer_role,approved_pdf_sha256,consent_text,signed_at)
      values (c.id,c.version,null,btrim(p->>'name'),'customer',t.approved_pdf_sha256,p->>'consent',moment);
    update tamano_private.signing_tokens set consumed_at=moment,customer_ink=p->'ink' where id=t.id;
    insert into public.audit_logs(actor_id,entity,entity_id,action) values(null,'contracts',c.id,'customer_signed');
    return jsonb_build_object('accepted',true);
  end if;

  if c.signed_at is not null or c.signing_cancelled_at is not null then raise exception 'SIGN_ACCESS'; end if;
  select * into cs from public.contract_signatures where contract_id=c.id and contract_version=c.version and signer_role='customer';
  if p_action in ('supplier_info','finalize') then
    if cs.id is null then raise exception 'SIGN_ACCESS'; end if;
    select * into t from tamano_private.signing_tokens where contract_id=c.id and contract_version=c.version
      and consumed_at is not null and approved_pdf_sha256=cs.approved_pdf_sha256;
    if not found then raise exception 'SIGN_ACCESS'; end if;
    if p_action='supplier_info' then
      return jsonb_build_object('name',cs.signer_name,'date',cs.signed_at,'ink',t.customer_ink,
        'path',t.approved_pdf_path,'hash',t.approved_pdf_sha256,'version',c.version,'supplierDate',moment);
    end if;
    if (p->>'version')::integer is distinct from c.version or p->>'approved' is distinct from t.approved_pdf_sha256
      or p->>'finalHash' is null or p->>'finalHash' !~ '^[0-9a-f]{64}$'
      or p->>'path' is distinct from (c.id::text || '/' || c.version::text || '/' || (p->>'finalHash') || '.pdf')
      or not exists (select 1 from storage.objects where bucket_id='tamano-signed-contracts' and name=p->>'path')
      or coalesce(length(btrim(p->>'name')),0) not between 2 and 120
      or p->>'consent' is distinct from 'אני מאשר/ת במפורש את חתימת ספק המוזיקה על החוזה.'
      or (p->>'date')::timestamptz is null or (p->>'date')::timestamptz > moment
      or (p->>'date')::timestamptz < greatest(cs.signed_at,moment-interval '5 minutes')
      then raise exception 'SIGN_INPUT'; end if;
    insert into public.contract_signatures
      (contract_id,contract_version,signer_user_id,signer_name,signer_role,approved_pdf_sha256,consent_text,signed_at)
      values (c.id,c.version,actor,btrim(p->>'name'),'supplier',t.approved_pdf_sha256,p->>'consent',(p->>'date')::timestamptz);
    update public.contracts set signed_at=(p->>'date')::timestamptz,signed_pdf_path=p->>'path',
      signed_pdf_sha256=p->>'finalHash' where id=c.id;
    insert into public.audit_logs(actor_id,entity,entity_id,action) values(actor,'contracts',c.id,'supplier_finalized');
    return jsonb_build_object('signed',true);
  end if;

  if cs.id is not null then raise exception 'SIGN_ACCESS'; end if;
  if p_action='prepare' then
    if c.version is distinct from (p->>'version')::integer or c.template_version is null then raise exception 'SIGN_ACCESS'; end if;
    return jsonb_build_object('prepared',true);
  end if;
  if p_action='issue' then
    if c.version is distinct from (p->>'version')::integer or c.template_version is null
      or p->>'approved' is null or p->>'approved' !~ '^[0-9a-f]{64}$' or octet_length(token)<>32
      or p->>'path' is distinct from (c.id::text || '/v' || c.version::text || '-layout2.pdf')
      or not exists (select 1 from storage.objects where bucket_id='tamano-contract-drafts' and name=p->>'path')
      then raise exception 'SIGN_INPUT'; end if;
  end if;
  update tamano_private.signing_tokens set revoked_at=moment where contract_id=c.id and revoked_at is null and consumed_at is null;
  if p_action='issue' then
    insert into tamano_private.signing_tokens
      (token_hash,contract_id,contract_version,signer_user_id,approved_pdf_sha256,approved_pdf_path,created_at,expires_at)
      values (token,c.id,c.version,null,p->>'approved',p->>'path',moment,moment+interval '7 days');
  elsif p_action='cancel' then
    update public.contracts set signing_cancelled_at=moment where id=c.id;
  end if;
  insert into public.audit_logs(actor_id,entity,entity_id,action) values(actor,'contracts',c.id,p_action);
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.tamano_signing(text,jsonb) from public, anon, authenticated;
grant execute on function public.tamano_signing(text,jsonb) to service_role;

commit;
