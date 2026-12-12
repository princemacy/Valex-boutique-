BEGIN;

-- The existing video upload pipeline already uses these two buckets, but
-- the metadata constraints had not been extended to allow the private staging
-- and public destination buckets. Keep the DB invariant aligned with storage_claim.
ALTER TABLE public.media_assets
  DROP CONSTRAINT IF EXISTS media_assets_bucket_check;
ALTER TABLE public.media_assets
  ADD CONSTRAINT media_assets_bucket_check
  CHECK (bucket = ANY (ARRAY[
    'product-images','product-videos','shop-logos','relay-photos','id-docs',
    'courier-docs','media-staging','video-staging','product-videos-public'
  ]::text[]));

ALTER TABLE public.media_assets
  DROP CONSTRAINT IF EXISTS media_assets_publish_bucket_check;
ALTER TABLE public.media_assets
  ADD CONSTRAINT media_assets_publish_bucket_check
  CHECK (publish_bucket IS NULL OR publish_bucket = ANY (ARRAY[
    'product-images','shop-logos','product-videos-public'
  ]::text[]));

ALTER TABLE public.media_assets
  ADD COLUMN IF NOT EXISTS moderation_provider text,
  ADD COLUMN IF NOT EXISTS moderation_model text,
  ADD COLUMN IF NOT EXISTS moderation_confidence numeric(5,4),
  ADD COLUMN IF NOT EXISTS moderation_categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS moderation_decision text,
  ADD COLUMN IF NOT EXISTS orientation text,
  ADD COLUMN IF NOT EXISTS aspect_ratio numeric(10,5),
  ADD COLUMN IF NOT EXISTS moderation_version integer NOT NULL DEFAULT 1;

ALTER TABLE public.media_assets
  DROP CONSTRAINT IF EXISTS media_assets_orientation_check;
ALTER TABLE public.media_assets
  ADD CONSTRAINT media_assets_orientation_check
  CHECK (orientation IS NULL OR orientation IN ('portrait','landscape','square','unknown'));

ALTER TABLE public.media_assets
  DROP CONSTRAINT IF EXISTS media_assets_moderation_decision_check;
ALTER TABLE public.media_assets
  ADD CONSTRAINT media_assets_moderation_decision_check
  CHECK (moderation_decision IS NULL OR moderation_decision IN ('approved','rejected','quarantined','retry'));

ALTER TABLE public.video_posts
  ADD COLUMN IF NOT EXISTS moderation_provider text,
  ADD COLUMN IF NOT EXISTS moderation_model text,
  ADD COLUMN IF NOT EXISTS moderation_confidence numeric(5,4),
  ADD COLUMN IF NOT EXISTS moderation_categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS orientation text,
  ADD COLUMN IF NOT EXISTS aspect_ratio numeric(10,5),
  ADD COLUMN IF NOT EXISTS moderation_version integer NOT NULL DEFAULT 1;

ALTER TABLE public.video_posts
  DROP CONSTRAINT IF EXISTS video_posts_orientation_check;
ALTER TABLE public.video_posts
  ADD CONSTRAINT video_posts_orientation_check
  CHECK (orientation IS NULL OR orientation IN ('portrait','landscape','square','unknown'));

-- AI decisions are server-side decisions. A caller with a service-role JWT may
-- update the moderation fields; ordinary users cannot self-publish or rewrite them.
CREATE OR REPLACE FUNCTION public.video_posts_guard_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_service_role boolean :=
    COALESCE(current_setting('request.jwt.claim.role', true) = 'service_role', false);
BEGIN
  IF TG_OP = 'INSERT' THEN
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
    NEW.moderation_version := 1;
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
     OR NEW.moderation_version IS DISTINCT FROM OLD.moderation_version THEN
    IF NOT v_service_role AND NOT COALESCE(public.is_admin(), false) THEN
      RAISE EXCEPTION 'La décision de modération est réservée au moteur automatique.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status THEN
      NEW.moderated_by := NULL;
      NEW.moderated_at := now();
    END IF;
  END IF;
  RETURN NEW;
END
$function$;

COMMENT ON COLUMN public.media_assets.moderation_provider IS 'Fournisseur IA ayant évalué le média; aucune approbation humaine requise.';
COMMENT ON COLUMN public.video_posts.moderation_provider IS 'Fournisseur IA ayant évalué la publication vidéo; aucune approbation humaine requise.';
COMMENT ON FUNCTION public.video_posts_guard_moderation() IS 'Empêche l’auto-publication par les utilisateurs; autorise le service-role serveur à appliquer les décisions IA.';

COMMIT;
