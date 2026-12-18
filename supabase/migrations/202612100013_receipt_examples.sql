begin;

-- The example counter is independent of official receipt numbering.
create table tamano_private.receipt_example_counter (
  singleton boolean primary key default true check (singleton),
  next_number bigint not null check (next_number >= 201)
);
insert into tamano_private.receipt_example_counter (next_number) values (201);

create table public.crm_receipt_examples (
  id uuid primary key,
  example_number bigint unique check (example_number >= 201),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  total_minor bigint not null check (total_minor > 0),
  updated_at timestamptz not null default now()
);

alter table tamano_private.receipt_example_counter enable row level security;
alter table public.crm_receipt_examples enable row level security;
revoke all on public.crm_receipt_examples, tamano_private.receipt_example_counter
  from public, anon, authenticated, service_role;
grant select on public.crm_receipt_examples to authenticated;
create policy receipt_examples_admin_read on public.crm_receipt_examples
  for select to authenticated using ((select public.is_crm_admin()));

create function tamano_private.lock_final_receipt_example()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.example_number is not null then raise exception 'EXAMPLE_LOCKED'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger lock_final_receipt_example before update or delete on public.crm_receipt_examples
  for each row execute function tamano_private.lock_final_receipt_example();

create function public.crm_receipt_example_change(p_action text, p_id uuid, p_snapshot jsonb default null)
returns public.crm_receipt_examples
language plpgsql security definer set search_path = '' as $$
declare
  example_row public.crm_receipt_examples;
  amount bigint;
  items jsonb;
begin
  if public.is_crm_admin() is distinct from true then raise exception 'EXAMPLE_ACCESS'; end if;
  if p_action = 'save' then
    if jsonb_typeof(p_snapshot->'payments') is distinct from 'array' then raise exception 'EXAMPLE_INPUT'; end if;
    if jsonb_array_length(p_snapshot->'payments') not between 1 and 6 then raise exception 'EXAMPLE_INPUT'; end if;
    if not coalesce(p_snapshot->>'kind' in ('deposit','partial','balance','full','other'), false)
      or not coalesce(p_snapshot->>'date' ~ '^\d{4}-\d{2}-\d{2}$', false)
      then raise exception 'EXAMPLE_INPUT'; end if;
    select sum((item->>'minor')::bigint),
      jsonb_agg(jsonb_build_object('method', item->>'method', 'minor', (item->>'minor')::bigint) order by position)
    into amount, items
    from jsonb_array_elements(p_snapshot->'payments') with ordinality as payment(item, position)
    where (item->>'minor') ~ '^[1-9][0-9]{0,7}$'
      and item->>'method' in ('cash','transfer','cheque','card','bit','paybox');
    if amount is null or jsonb_array_length(items) <> jsonb_array_length(p_snapshot->'payments')
      then raise exception 'EXAMPLE_INPUT'; end if;
    insert into public.crm_receipt_examples(id, snapshot, total_minor)
    values (p_id, jsonb_build_object('date', (p_snapshot->>'date')::date, 'kind', p_snapshot->>'kind', 'payments', items), amount)
    on conflict (id) do update set snapshot = excluded.snapshot,
      total_minor = excluded.total_minor, updated_at = now()
    returning * into example_row;
  elsif p_action = 'finalize' then
    select * into example_row from public.crm_receipt_examples where id = p_id for update;
    if not found then raise exception 'EXAMPLE_MISSING'; end if;
    if example_row.example_number is null then
      update tamano_private.receipt_example_counter set next_number = next_number + 1
      where singleton returning next_number - 1 into amount;
      if not found then raise exception 'EXAMPLE_COUNTER_MISSING'; end if;
      update public.crm_receipt_examples set example_number = amount, updated_at = now()
      where id = p_id returning * into example_row;
    end if;
  else
    raise exception 'EXAMPLE_INPUT';
  end if;
  return example_row;
end;
$$;
revoke all on function public.crm_receipt_example_change(text, uuid, jsonb) from public, anon;
grant execute on function public.crm_receipt_example_change(text, uuid, jsonb) to authenticated;

commit;
