BEGIN;

CREATE OR REPLACE FUNCTION public.video_posts_guard_requested_product()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_service_role boolean := COALESCE(
    current_setting('request.jwt.claim.role', true) = 'service_role',
    false
  );
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.publication_type = 'product' THEN
      NEW.product_selection_required := true;

      IF NEW.requested_product_id IS NULL OR NEW.shop_id IS NULL
         OR NOT EXISTS (
           SELECT 1
           FROM public.products p
           JOIN public.shops s ON s.id = p.shop_id
           WHERE p.id = NEW.requested_product_id
             AND p.shop_id = NEW.shop_id
             AND p.status = 'published'
             AND p.is_demo = false
             AND p.video_path IS NULL
             AND s.status = 'approved'
             AND s.is_active = true
             AND s.is_demo = false
             AND (
               s.owner_id = NEW.user_id
               OR private.influencer_shop_has_permission(NEW.shop_id, 'media.manage')
             )
         ) THEN
        RAISE EXCEPTION 'Choisissez un produit publié de votre boutique autorisée.'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      NEW.product_selection_required := false;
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
         AND p.is_demo = false
         AND p.video_path IS NULL
         AND s.status = 'approved'
         AND s.is_active = true
         AND s.is_demo = false
     ) THEN
    RAISE EXCEPTION 'Le produit choisi n’est plus disponible pour cette publication.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.video_posts_guard_requested_product()
  FROM PUBLIC, anon, authenticated;

COMMIT;
