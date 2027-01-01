-- Nouveau délai « 3 à 15 jours » : le chrono de livraison doit le connaître,
-- sinon il retombe sur 72 heures et la boutique est comptée en retard.
CREATE OR REPLACE FUNCTION private.delivery_label_hours(p_label text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT CASE btrim(coalesce(p_label,''))
    WHEN '24h' THEN 24
    WHEN '48h' THEN 48
    WHEN '2 à 3 jours' THEN 72
    WHEN '3 à 5 jours' THEN 120
    WHEN '3 à 15 jours' THEN 360
    WHEN '1 à 3 semaines' THEN 504
  END;
$function$;
REVOKE ALL ON FUNCTION private.delivery_label_hours(text) FROM PUBLIC, anon, authenticated;
