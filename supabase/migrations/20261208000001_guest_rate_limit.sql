-- IP-based rate limit for guest AI explanations (max 5 per IP hash).
create table public.guest_explain_usage (
  ip_hash text primary key,
  count integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.guest_explain_usage enable row level security;

create or replace function public.consume_guest_explain(p_ip_hash text, p_limit integer default 5)
returns table (allowed boolean, remaining integer, used integer)
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.guest_explain_usage (ip_hash, count, updated_at)
  values (p_ip_hash, 1, now())
  on conflict (ip_hash) do update
    set count = public.guest_explain_usage.count + 1,
        updated_at = now()
    where public.guest_explain_usage.count < p_limit
  returning count into v_count;

  if v_count is null then
    select g.count into v_count from public.guest_explain_usage g where g.ip_hash = p_ip_hash;
    return query select false, 0, coalesce(v_count, p_limit);
  else
    return query select true, greatest(p_limit - v_count, 0), v_count;
  end if;
end;
$$;

revoke all on function public.consume_guest_explain(text, integer) from public, anon, authenticated;
grant execute on function public.consume_guest_explain(text, integer) to service_role;
