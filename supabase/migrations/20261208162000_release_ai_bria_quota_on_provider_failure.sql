-- Release Luma's internal free-call reservation when a provider request fails.
-- A failed upstream request must not permanently consume the seller's daily allowance.
create or replace function private.release_ai_bria_call()
returns void
language plpgsql
security definer
set search_path = pg_catalog, private, pg_temp
as $$
begin
  update private.ai_bria_daily_usage
     set calls = greatest(calls - 1, 0), updated_at = now()
   where usage_day = (now() at time zone 'America/Port-au-Prince')::date
     and calls > 0;
end;
$$;
revoke all on function private.release_ai_bria_call() from public, anon, authenticated;
grant execute on function private.release_ai_bria_call() to service_role;

create or replace function public.release_ai_bria_call()
returns void
language sql
security definer
set search_path = public, private, pg_temp
as $$ select private.release_ai_bria_call(); $$;
revoke all on function public.release_ai_bria_call() from public, anon, authenticated;
grant execute on function public.release_ai_bria_call() to service_role;
