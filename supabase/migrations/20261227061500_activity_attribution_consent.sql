create or replace function public.record_activity_attributed(
  p_kind text,
  p_ref text default null,
  p_visitor text default null,
  p_attribution jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = 'pg_catalog','public','private','pg_temp'
as $function$
declare
  v_source text;
  v_referrer_host text;
  v_utm_source text;
  v_utm_medium text;
  v_utm_campaign text;
  v_utm_content text;
  v_utm_term text;
  v_meta jsonb;
begin
  if p_kind is null or p_kind <> 'visit' then
    raise exception 'Action inconnue.' using errcode='22023';
  end if;
  if length(coalesce(p_ref,'')) > 120 or length(coalesce(p_visitor,'')) > 64 then
    raise exception 'Données trop longues.' using errcode='22023';
  end if;

  v_referrer_host := nullif(left(lower(regexp_replace(
    coalesce(p_attribution->>'referrer_host',''),
    '[^a-zA-Z0-9.-]','','g'
  )),120),'');
  v_utm_source := nullif(left(regexp_replace(coalesce(p_attribution->>'utm_source',''),'[^[:alnum:]_. -]','','g'),100),'');
  v_utm_medium := nullif(left(regexp_replace(coalesce(p_attribution->>'utm_medium',''),'[^[:alnum:]_. -]','','g'),100),'');
  v_utm_campaign := nullif(left(regexp_replace(coalesce(p_attribution->>'utm_campaign',''),'[^[:alnum:]_. -]','','g'),120),'');
  v_utm_content := nullif(left(regexp_replace(coalesce(p_attribution->>'utm_content',''),'[^[:alnum:]_. -]','','g'),120),'');
  v_utm_term := nullif(left(regexp_replace(coalesce(p_attribution->>'utm_term',''),'[^[:alnum:]_. -]','','g'),120),'');
  v_source := coalesce(v_utm_source,v_referrer_host,
    nullif(left(regexp_replace(coalesce(p_attribution->>'source',''),'[^[:alnum:]_. -]','','g'),100),''),'direct');

  -- Persist only explicit, allow-listed attribution fields. Never persist full URLs,
  -- query strings, IP addresses, user agents, account identifiers or emails.
  v_meta := jsonb_strip_nulls(jsonb_build_object(
    'source',v_source,'referrer_host',v_referrer_host,'utm_source',v_utm_source,
    'utm_medium',v_utm_medium,'utm_campaign',v_utm_campaign,
    'utm_content',v_utm_content,'utm_term',v_utm_term
  ));

  perform private.take_limit('activity',60);
  insert into public.activity_log(kind,user_id,visitor_id,ref,meta)
  values ('visit',auth.uid(),nullif(p_visitor,''),nullif(p_ref,''),v_meta);
end;
$function$;

revoke all on function public.record_activity_attributed(text,text,text,jsonb) from public;
grant execute on function public.record_activity_attributed(text,text,text,jsonb) to anon, authenticated;