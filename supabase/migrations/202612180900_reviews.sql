begin;
create table tamano_private.reviews (
 event_id uuid primary key references public.events(id) on delete cascade,
 customer_id uuid not null,
 digest text unique, sent timestamptz, received timestamptz,
 body text check(length(body) between 1 and 1200),
 consent boolean not null default false, approved boolean not null default false,
 visible boolean not null default false, position integer not null default 100,
 check(not approved or (consent and body is not null)),
 check(not visible or approved)
);
alter table tamano_private.reviews enable row level security;
revoke all on tamano_private.reviews from public,anon,authenticated,service_role;

create view tamano_private.active_reviews as
 select e.id,e.customer_id,e.event_date,e.status,r.sent,r.received,r.body,r.consent,r.approved,r.visible,r.position
 from public.events e left join tamano_private.reviews r on r.event_id=e.id and r.customer_id=e.customer_id
 where not exists(select from public.crm_recycled_events t where t.id=e.id) and e.status <> 'בוטל';
revoke all on tamano_private.active_reviews from public,anon,authenticated,service_role;

create function public.tamano_reviews(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare eid uuid := (p->>'id')::uuid; result jsonb;
begin
 if op='feed' then
  select jsonb_agg(body order by position,received desc,id) into result
  from tamano_private.active_reviews where consent and approved and visible;
  return coalesce(result,'[]');
 elsif op='submit' then
  update tamano_private.reviews r set digest=null,body=p->>'body',consent=(p->>'consent')::boolean,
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
  update tamano_private.reviews set approved=(p->>'approved')::boolean,visible=(p->>'visible')::boolean,
   position=(p->>'position')::integer where event_id=eid and consent and received is not null;
 else raise exception 'invalid action';
 end if;
 return to_jsonb(found);
end $$;
revoke all on function public.tamano_reviews(text,jsonb) from public,anon,authenticated;
grant execute on function public.tamano_reviews(text,jsonb) to service_role;
commit;