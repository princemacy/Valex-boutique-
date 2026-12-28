-- Prioritize incoming/missed call alerts in the existing Web Push queue.
-- The same private dispatcher, subscriptions, VAPID keys and retry policy remain in use.
CREATE OR REPLACE FUNCTION public.push_due(p_limit integer DEFAULT 50)
RETURNS TABLE(
  delivery_id bigint,
  notif_id uuid,
  sub_id uuid,
  endpoint text,
  p256dh text,
  auth text,
  title text,
  body text,
  data jsonb,
  attempts integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_limit int;
BEGIN
  v_limit := least(greatest(coalesce(p_limit, 50), 1), 200);

  INSERT INTO public.notification_deliveries(notification_id, subscription_id)
  SELECT n.id, s.id
  FROM public.notifications n
  JOIN public.push_subscriptions s
    ON s.user_id = n.user_id AND s.status = 'active'
  LEFT JOIN public.notification_preferences pref
    ON pref.user_id = n.user_id AND pref.kind = n.kind
  LEFT JOIN public.notification_preferences pref_all
    ON pref_all.user_id = n.user_id AND pref_all.kind = '*'
  WHERE n.created_at > now() - interval '24 hours'
    AND coalesce(pref.push_enabled, pref_all.push_enabled, true)
  ORDER BY
    CASE WHEN n.kind LIKE 'call\_%' ESCAPE '\' THEN 0 ELSE 1 END,
    n.created_at DESC
  LIMIT 500
  ON CONFLICT (notification_id, subscription_id) DO NOTHING;

  RETURN QUERY
  WITH candidate AS (
    SELECT d.id
    FROM public.notification_deliveries d
    JOIN public.push_subscriptions s2
      ON s2.id = d.subscription_id AND s2.status = 'active'
    JOIN public.notifications n2
      ON n2.id = d.notification_id
    WHERE (
      d.status = 'pending'
      OR (d.status = 'sending' AND d.claimed_at < now() - interval '5 minutes')
    )
      AND d.attempts < 5
    ORDER BY
      CASE WHEN n2.kind LIKE 'call\_%' ESCAPE '\' THEN 0 ELSE 1 END,
      CASE WHEN n2.kind LIKE 'call\_%' ESCAPE '\' THEN n2.created_at END DESC NULLS LAST,
      d.id ASC
    FOR UPDATE OF d SKIP LOCKED
    LIMIT v_limit
  ), claimed AS (
    UPDATE public.notification_deliveries d
    SET status = 'sending',
        attempts = d.attempts + 1,
        claimed_at = now()
    FROM candidate c
    WHERE d.id = c.id
    RETURNING d.id, d.notification_id, d.subscription_id, d.attempts
  )
  SELECT
    cl.id,
    cl.notification_id,
    cl.subscription_id,
    s.endpoint,
    s.p256dh,
    s.auth,
    n.title,
    n.body,
    n.data,
    cl.attempts
  FROM claimed cl
  JOIN public.notifications n ON n.id = cl.notification_id
  JOIN public.push_subscriptions s ON s.id = cl.subscription_id
  ORDER BY
    CASE WHEN n.kind LIKE 'call\_%' ESCAPE '\' THEN 0 ELSE 1 END,
    cl.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.push_due(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_due(integer)
  TO service_role;
