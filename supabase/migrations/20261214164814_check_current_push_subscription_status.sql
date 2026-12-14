-- Read only the current user's subscription status without exposing endpoints.
-- A browser can retain a PushSubscription after the push provider has returned 404/410.
create or replace function public.my_push_subscription_status(p_endpoint text)
returns text
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_endpoint text := trim(coalesce(p_endpoint, ''));
  v_hash text;
  v_status text;
begin
  if v_user is null then
    raise exception 'Connexion requise.';
  end if;

  if length(v_endpoint) < 20
     or length(v_endpoint) > 2000
     or v_endpoint !~ '^https://[^[:space:]]+$' then
    return 'missing';
  end if;

  v_hash := encode(extensions.digest(v_endpoint, 'sha256'), 'hex');

  select s.status
    into v_status
  from public.push_subscriptions s
  where s.user_id = v_user
    and s.endpoint_hash = v_hash
  limit 1;

  return coalesce(v_status, 'missing');
end
$function$;

revoke all on function public.my_push_subscription_status(text) from public, anon;
grant execute on function public.my_push_subscription_status(text) to authenticated;
