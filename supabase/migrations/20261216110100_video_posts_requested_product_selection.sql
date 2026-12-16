BEGIN;

ALTER TABLE public.video_posts
  ADD COLUMN IF NOT EXISTS requested_product_id uuid
    REFERENCES public.products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS product_selection_required boolean
    NOT NULL DEFAULT false;

COMMENT ON COLUMN public.video_posts.requested_product_id IS
  'Produit précis choisi par le vendeur lors de la publication; le moteur automatique ne peut confirmer que ce produit.';
COMMENT ON COLUMN public.video_posts.product_selection_required IS
  'Vrai pour les nouvelles vidéos de produit; distingue ces choix explicites des anciennes publications classées automatiquement.';

CREATE INDEX IF NOT EXISTS video_posts_requested_product_id_idx
  ON public.video_posts(requested_product_id)
  WHERE requested_product_id IS NOT NULL;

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
  v_admin boolean := COALESCE(public.is_admin(), false);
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
     AND NOT v_service_role AND NOT v_admin THEN
    RAISE EXCEPTION 'Le type de sélection du produit est immuable.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.requested_product_id IS DISTINCT FROM OLD.requested_product_id
     AND NOT v_service_role AND NOT v_admin THEN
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

DROP TRIGGER IF EXISTS video_posts_guard_requested_product
  ON public.video_posts;
CREATE TRIGGER video_posts_guard_requested_product
BEFORE INSERT OR UPDATE OF requested_product_id, product_selection_required, publication_type, shop_id
ON public.video_posts
FOR EACH ROW
EXECUTE FUNCTION public.video_posts_guard_requested_product();

COMMIT;
