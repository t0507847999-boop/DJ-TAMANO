begin;
alter table public.customers
  add column business_name text check(length(business_name)<=254),
  add column company_number text check(company_number is null or company_number='' or company_number ~ '^[0-9]{9}$');

grant insert (business_name,company_number), update (business_name,company_number)
  on public.customers to authenticated;

create table public.crm_recycled_customers (
  id uuid primary key references public.customers(id),
  recycled_at timestamptz not null default now()
);
alter table public.crm_recycled_customers enable row level security;
revoke all on public.crm_recycled_customers from public,anon,authenticated,service_role;
grant select on public.crm_recycled_customers to authenticated;
create policy customer_trash_read on public.crm_recycled_customers for select to authenticated
 using ((select public.is_crm_admin()));

create function public.crm_recycle_customer(p_id uuid,p_restore boolean)
returns text language plpgsql security definer set search_path='' as $$
begin
  if public.is_crm_admin() is distinct from true then raise exception 'RECYCLE_ACCESS'; end if;
  perform 1 from public.customers where id=p_id for update;
  if not found then return 'missing'; end if;
  if p_restore then
    delete from public.crm_recycled_customers where id=p_id;
  else
    insert into public.crm_recycled_customers(id) values(p_id) on conflict do nothing;
  end if;
  return 'ok';
end $$;
revoke all on function public.crm_recycle_customer(uuid,boolean) from public,anon,service_role;
grant execute on function public.crm_recycle_customer(uuid,boolean) to authenticated;
commit;
