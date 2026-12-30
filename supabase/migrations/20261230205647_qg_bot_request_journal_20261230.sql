CREATE OR REPLACE FUNCTION public.admin_qg_bot_details(
  p_since timestamptz,
  p_until timestamptz,
  p_limit integer DEFAULT 200
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 200), 1), 500);
  v_result jsonb;
BEGIN
  IF public.is_admin() IS NOT TRUE
     OR public.current_aal() IS DISTINCT FROM 'aal2' THEN
    RAISE EXCEPTION 'Accès réservé au QG administrateur avec MFA AAL2.'
      USING errcode = '42501';
  END IF;

  IF p_since IS NULL OR p_until IS NULL OR p_until <= p_since
     OR p_until - p_since > interval '366 days' THEN
    RAISE EXCEPTION 'Période de statistiques invalide.'
      USING errcode = '22023';
  END IF;

  WITH scoped AS (
    SELECT id, created_at, actor, actor_name, event, route, item, detail,
           ip, country, source, campaign, duration_ms
    FROM private.visit_trace
    WHERE actor <> 'human'
      AND created_at >= p_since
      AND created_at < p_until
  ),
  groups AS (
    SELECT actor, COALESCE(NULLIF(actor_name, ''), 'Robot non identifié') AS name,
           COUNT(*)::bigint AS events,
           COUNT(*) FILTER (WHERE event = 'page')::bigint AS page_requests,
           COUNT(DISTINCT route)::bigint AS distinct_routes,
           MIN(created_at) AS first_seen,
           MAX(created_at) AS last_seen
    FROM scoped
    GROUP BY actor, actor_name
  ),
  limited AS (
    SELECT *
    FROM scoped
    ORDER BY created_at DESC, id DESC
    LIMIT v_limit
  )
  SELECT jsonb_build_object(
    'generated_at', now(),
    'since', p_since,
    'until', p_until,
    'summary', jsonb_build_object(
      'total_events', (SELECT COUNT(*) FROM scoped),
      'returned_events', (SELECT COUNT(*) FROM limited),
      'limit', v_limit,
      'agents', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'actor', actor,
            'name', name,
            'events', events,
            'page_requests', page_requests,
            'distinct_routes', distinct_routes,
            'first_seen', first_seen,
            'last_seen', last_seen
          )
          ORDER BY events DESC, name
        )
        FROM groups
      ), '[]'::jsonb)
    ),
    'events', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'time', created_at,
          'actor', actor,
          'agent', COALESCE(NULLIF(actor_name, ''), 'Robot non identifié'),
          'event', event,
          'route', COALESCE(NULLIF(route, ''), 'unknown'),
          'item', item,
          'detail', detail,
          'ip_masked',
            CASE
              WHEN ip IS NULL THEN NULL
              WHEN family(ip) = 4 THEN
                split_part(host(ip), '.', 1) || '.' ||
                split_part(host(ip), '.', 2) || '.x.x'
              ELSE left(host(ip), 12) || '…'
            END,
          'country', country,
          'source', source,
          'campaign', campaign,
          'duration_ms', duration_ms
        )
        ORDER BY created_at DESC, id DESC
      )
      FROM limited
    ), '[]'::jsonb),
    'duration_note',
      'La durée de lecture d’un robot n’est pas mesurable côté navigateur. duration_ms reste vide pour les robots ; les horodatages représentent les requêtes HTTP observées.'
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_qg_bot_details(timestamptz, timestamptz, integer)
  FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_qg_bot_details(timestamptz, timestamptz, integer)
  TO authenticated;
