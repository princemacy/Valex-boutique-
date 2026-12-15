BEGIN;

ALTER TABLE public.video_posts
  ADD COLUMN IF NOT EXISTS product_id uuid
  REFERENCES public.products(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS video_posts_product_id_idx
  ON public.video_posts(product_id)
  WHERE product_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.video_posts_guard_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_service_role boolean := COALESCE(current_setting('request.jwt.claim.role', true) = 'service_role', false);
  v_admin boolean := COALESCE(public.is_admin(), false);
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.category := 'Autre';
    NEW.product_id := NULL;
    NEW.moderation_status := 'pending';
    NEW.moderated_by := NULL;
    NEW.moderated_at := NULL;
    NEW.moderation_note := NULL;
    NEW.moderation_provider := NULL;
    NEW.moderation_model := NULL;
    NEW.moderation_confidence := NULL;
    NEW.moderation_categories := '[]'::jsonb;
    NEW.orientation := NULL;
    NEW.aspect_ratio := NULL;
    NEW.moderation_version := 2;
    RETURN NEW;
  END IF;

  IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status
     OR NEW.moderated_by IS DISTINCT FROM OLD.moderated_by
     OR NEW.moderated_at IS DISTINCT FROM OLD.moderated_at
     OR NEW.moderation_note IS DISTINCT FROM OLD.moderation_note
     OR NEW.moderation_provider IS DISTINCT FROM OLD.moderation_provider
     OR NEW.moderation_model IS DISTINCT FROM OLD.moderation_model
     OR NEW.moderation_confidence IS DISTINCT FROM OLD.moderation_confidence
     OR NEW.moderation_categories IS DISTINCT FROM OLD.moderation_categories
     OR NEW.orientation IS DISTINCT FROM OLD.orientation
     OR NEW.aspect_ratio IS DISTINCT FROM OLD.aspect_ratio
     OR NEW.moderation_version IS DISTINCT FROM OLD.moderation_version
     OR NEW.category IS DISTINCT FROM OLD.category
     OR NEW.product_id IS DISTINCT FROM OLD.product_id THEN
    IF NOT v_service_role AND NOT v_admin THEN
      -- Allow ON DELETE SET NULL from the product FK, but no user-driven product/category edits.
      IF NOT (NEW.product_id IS NULL AND OLD.product_id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = OLD.product_id)
              AND NEW.category IS NOT DISTINCT FROM OLD.category
              AND NEW.moderation_status IS NOT DISTINCT FROM OLD.moderation_status
              AND NEW.moderated_by IS NOT DISTINCT FROM OLD.moderated_by
              AND NEW.moderated_at IS NOT DISTINCT FROM OLD.moderated_at
              AND NEW.moderation_note IS NOT DISTINCT FROM OLD.moderation_note
              AND NEW.moderation_provider IS NOT DISTINCT FROM OLD.moderation_provider
              AND NEW.moderation_model IS NOT DISTINCT FROM OLD.moderation_model
              AND NEW.moderation_confidence IS NOT DISTINCT FROM OLD.moderation_confidence
              AND NEW.moderation_categories IS NOT DISTINCT FROM OLD.moderation_categories
              AND NEW.orientation IS NOT DISTINCT FROM OLD.orientation
              AND NEW.aspect_ratio IS NOT DISTINCT FROM OLD.aspect_ratio
              AND NEW.moderation_version IS NOT DISTINCT FROM OLD.moderation_version) THEN
        RAISE EXCEPTION 'La catégorie et le rattachement produit sont réservés au moteur automatique.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  IF NEW.category IS NULL OR NEW.category NOT IN (
    'Application', 'Service', 'Promotion', 'Démonstration / tutoriel',
    'Annonce', 'Événement', 'Autre'
  ) THEN
    RAISE EXCEPTION 'Catégorie vidéo invalide.' USING ERRCODE = '23514';
  END IF;

  IF NEW.product_id IS NOT NULL THEN
    IF NEW.moderation_status <> 'published' OR NEW.shop_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.products p
      JOIN public.shops s ON s.id = p.shop_id
      WHERE p.id = NEW.product_id
        AND p.shop_id = NEW.shop_id
        AND p.status = 'published'
        AND p.is_demo = false
        AND p.video_path = NEW.storage_path
        AND s.status = 'approved'
        AND s.is_active = true
        AND s.is_demo = false
    ) THEN
      RAISE EXCEPTION 'Association vidéo-produit non autorisée ou non publiée.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status THEN
    NEW.moderated_by := NULL;
    NEW.moderated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.video_posts_clear_product_video()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF OLD.product_id IS NOT NULL THEN
    UPDATE public.products
       SET video_path = NULL
     WHERE id = OLD.product_id
       AND video_path = OLD.storage_path;
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.video_posts_clear_product_video() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS video_posts_clear_product_video ON public.video_posts;
CREATE TRIGGER video_posts_clear_product_video
AFTER DELETE ON public.video_posts
FOR EACH ROW EXECUTE FUNCTION public.video_posts_clear_product_video();

COMMIT;
