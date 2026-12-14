-- The push test must use the same direct Web Push queue as real app notifications.
-- The previous implementation called legacy ntfy via push_to(), which can fail
-- silently and never creates notification_deliveries for Web Push.
create or replace function public.push_test()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Connexion requise.';
  end if;

  perform public.notify_user(
    p_user => v_user,
    p_kind => 'push_test',
    p_title => 'VAlex fonctionne',
    p_body => 'Les notifications push de VAlex arrivent sur cet appareil.',
    p_dedupe_key => 'push_test:' || v_user::text || ':' || gen_random_uuid()::text,
    p_data => jsonb_build_object('url', '/', 'tag', 'valex-push-test')
  );
end
$function$;
