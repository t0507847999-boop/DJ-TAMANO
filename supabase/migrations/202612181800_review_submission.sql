begin;
alter table tamano_private.reviews
 add column consent_notice text,
 add column consent_at timestamptz,
 drop constraint reviews_check1,
 add constraint reviews_public_consent check(not visible or (consent and received is not null and body is not null));
-- Keep approved solely as historical data for the old quote picker.
create or replace function public.tamano_reviews(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare eid uuid := (p->>'id')::uuid; result jsonb;
begin
 if op='feed' then
  select jsonb_agg(body order by position,received desc,id) into result
  from tamano_private.active_reviews where consent and visible;
  return coalesce(result,'[]');
 elsif op in ('submit','submit_notice') then
  if op='submit_notice' and (p->>'notice') is distinct from 'בשליחת ההמלצה אתם מסכימים שניתן יהיה לשתף אותה באתר וברשתות החברתיות של DJ TAMANO' then return null; end if;
  update tamano_private.reviews r set digest=null,body=p->>'body',consent=case when op='submit_notice' then true else (p->>'consent')::boolean end,
    consent_notice=case when op='submit_notice' then p->>'notice' end,
    consent_at=case when op='submit_notice' then now() end,
    received=now(),sent=coalesce(sent,now())
   where digest=p->>'digest' and received is null and exists
    (select from tamano_private.active_reviews a where a.id=r.event_id and a.customer_id=r.customer_id)
   returning event_id into eid;
  return to_jsonb(eid);
 elsif op='due' then
  return coalesce((select jsonb_agg(id) from tamano_private.active_reviews
    where event_date=(now() at time zone 'Asia/Jerusalem')::date-1 and status in ('מאושר','הושלם')
    and sent is null and received is null and (now() at time zone 'Asia/Jerusalem')::time >= time '10:00'),'[]');
 elsif op='verify' then
  return to_jsonb(exists(select from tamano_private.admins where user_id=(p->>'actor')::uuid)
    and exists(select from tamano_private.active_reviews where id=eid and
    (case when p->>'kind'='received' then received is not null else sent is null and received is null end)));
 elsif op='list' then
  return coalesce((select jsonb_agg(to_jsonb(a)-'customer_id'-'status'-'event_date' order by position,received desc,id)
   from tamano_private.active_reviews a where consent is not null),'[]');
 elsif op='invite' then
  insert into tamano_private.reviews as r(event_id,customer_id,digest)
   select id,customer_id,p->>'digest' from tamano_private.active_reviews where id=eid and customer_id=(p->>'customer')::uuid
   on conflict(event_id) do update set digest=excluded.digest
    where r.received is null and r.customer_id=excluded.customer_id;
 elsif op='sent' then
  update tamano_private.reviews set sent=coalesce(sent,now()) where event_id=eid;
 elsif op='manage' then
  update tamano_private.reviews set visible=(p->>'visible')::boolean where event_id=eid and consent and received is not null;
 else raise exception 'invalid action';
 end if;
 return to_jsonb(found);
end $$;
revoke all on function public.tamano_reviews(text,jsonb) from public,anon,authenticated;
grant execute on function public.tamano_reviews(text,jsonb) to service_role;
commit;