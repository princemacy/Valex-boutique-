BEGIN;

-- The private schema is intentionally not exposed to authenticated clients.
-- These trigger functions must run with their trusted owner privileges so the
-- existing private.influencer_shop_has_permission() helper can be evaluated.
-- The JWT identity is still read with auth.uid(); SECURITY DEFINER does not
-- change the caller's request claims.

CREATE OR REPLACE FUNCTION public.video_posts_sync_author()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_first_name text;
  v_last_name text;
  v_username text;
  v_avatar_url text;
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> NEW.user_id THEN
    RAISE EXCEPTION 'Vous ne pouvez publier qu’en votre propre nom.'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.first_name, p.last_name, p.username, p.avatar_url
    INTO v_first_name, v_last_name, v_username, v_avatar_url
  FROM public.profiles p
  WHERE p.id = NEW.user_id;

  NEW.author_name := COALESCE(
    NULLIF(BTRIM(CONCAT_WS(' ', v_first_name, v_last_name)), ''),
    NULLIF(BTRIM(v_username), ''),
    'Membre VAlex'
  );
  NEW.author_avatar_url := NULLIF(BTRIM(v_avatar_url), '');

  IF NEW.shop_id IS NOT NULL
     AND auth.uid() IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM public.shops s
       WHERE s.id = NEW.shop_id
         AND s.status = 'approved'
         AND s.is_active = TRUE
         AND s.is_demo = FALSE
         AND (
           s.owner_id = auth.uid()
           OR private.influencer_shop_has_permission(NEW.shop_id, 'media.manage')
         )
     ) THEN
    RAISE EXCEPTION 'Vous ne pouvez associer cette vidéo qu’à une boutique approuvée que vous êtes autorisé à gérer.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

-- A trigger function is not a public RPC endpoint. The existing trigger
-- remains attached; callers must not execute this function directly.
REVOKE ALL ON FUNCTION public.video_posts_sync_author()
  FROM PUBLIC, anon, authenticated;


CREATE OR REPLACE FUNCTION public.video_posts_guard_requested_product()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_service_role boolean := COALESCE(
    current_setting('request.jwt.claim.role', true) = 'service_role',
    false
  );
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.publication_type = 'product' THEN
      NEW.product_selection_required := TRUE;

      IF NEW.requested_product_id IS NULL OR NEW.shop_id IS NULL
         OR NOT EXISTS (
           SELECT 1
           FROM public.products p
           JOIN public.shops s ON s.id = p.shop_id
           WHERE p.id = NEW.requested_product_id
             AND p.shop_id = NEW.shop_id
             AND p.status = 'published'
             AND p.is_demo = FALSE
             AND p.video_path IS NULL
             AND s.status = 'approved'
             AND s.is_active = TRUE
             AND s.is_demo = FALSE
             AND (
               s.owner_id = NEW.user_id
               OR private.influencer_shop_has_permission(NEW.shop_id, 'media.manage')
             )
         ) THEN
        RAISE EXCEPTION 'Choisissez un produit publié de votre boutique autorisée.'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      NEW.product_selection_required := FALSE;
      IF NEW.requested_product_id IS NOT NULL THEN
        RAISE EXCEPTION 'Une vidéo générale ne peut pas réserver un produit.'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.product_selection_required IS DISTINCT FROM OLD.product_selection_required
     AND NOT v_service_role THEN
    RAISE EXCEPTION 'Le type de sélection du produit est immuable.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.requested_product_id IS DISTINCT FROM OLD.requested_product_id
     AND NOT v_service_role THEN
    -- A product deletion may clear the FK; all other client changes are forbidden.
    IF NOT (
      NEW.requested_product_id IS NULL
      AND OLD.requested_product_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.products p WHERE p.id = OLD.requested_product_id
      )
    ) THEN
      RAISE EXCEPTION 'Le produit choisi ne peut pas être remplacé après l’envoi.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.requested_product_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM public.products p
       JOIN public.shops s ON s.id = p.shop_id
       WHERE p.id = NEW.requested_product_id
         AND p.shop_id = NEW.shop_id
         AND p.status = 'published'
         AND p.is_demo = FALSE
         AND p.video_path IS NULL
         AND s.status = 'approved'
         AND s.is_active = TRUE
         AND s.is_demo = FALSE
     ) THEN
    RAISE EXCEPTION 'Le produit choisi n’est plus disponible pour cette publication.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

-- Keep the trigger callable by PostgreSQL while preventing direct client use.
REVOKE ALL ON FUNCTION public.video_posts_guard_requested_product()
  FROM PUBLIC, anon, authenticated;

COMMIT;
