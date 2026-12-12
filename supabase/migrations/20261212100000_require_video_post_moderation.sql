BEGIN;

-- Standalone videos must be explicitly approved before they appear in public feeds.
ALTER TABLE public.video_posts
  ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS moderated_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS moderated_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS moderation_note text NULL;

ALTER TABLE public.video_posts
  DROP CONSTRAINT IF EXISTS video_posts_moderation_status_check;
ALTER TABLE public.video_posts
  ADD CONSTRAINT video_posts_moderation_status_check
  CHECK (moderation_status IN ('pending','published','rejected','quarantined'));

-- Existing rows are zero in production, but keep a safe pending backfill for any
-- row created between the audit and migration.
UPDATE public.video_posts
SET moderation_status='pending', moderated_by=NULL, moderated_at=NULL
WHERE moderation_status IS NULL OR moderation_status NOT IN ('pending','published','rejected','quarantined');

CREATE OR REPLACE FUNCTION public.video_posts_guard_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.moderation_status := 'pending';
    NEW.moderated_by := NULL;
    NEW.moderated_at := NULL;
    NEW.moderation_note := NULL;
    RETURN NEW;
  END IF;

  IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status
     OR NEW.moderated_by IS DISTINCT FROM OLD.moderated_by
     OR NEW.moderated_at IS DISTINCT FROM OLD.moderated_at
     OR NEW.moderation_note IS DISTINCT FROM OLD.moderation_note THEN
    IF NOT public.is_admin() THEN
      RAISE EXCEPTION 'Seul un membre de modération avec double vérification peut décider du statut vidéo.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status THEN
      NEW.moderated_by := auth.uid();
      NEW.moderated_at := now();
    END IF;
  END IF;
  RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS video_posts_guard_moderation ON public.video_posts;
CREATE TRIGGER video_posts_guard_moderation
BEFORE INSERT OR UPDATE ON public.video_posts
FOR EACH ROW EXECUTE FUNCTION public.video_posts_guard_moderation();

DROP POLICY IF EXISTS video_posts_public_read ON public.video_posts;
CREATE POLICY video_posts_public_read
ON public.video_posts FOR SELECT TO anon, authenticated
USING (moderation_status = 'published');

DROP POLICY IF EXISTS video_posts_owner_read ON public.video_posts;
CREATE POLICY video_posts_owner_read
ON public.video_posts FOR SELECT TO authenticated
USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS video_posts_admin_read ON public.video_posts;
CREATE POLICY video_posts_admin_read
ON public.video_posts FOR SELECT TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS video_posts_admin_update ON public.video_posts;
CREATE POLICY video_posts_admin_update
ON public.video_posts FOR UPDATE TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

COMMENT ON COLUMN public.video_posts.moderation_status IS
  'pending by default; only published rows are visible in public video feeds. Decisions require admin AAL2.';

COMMIT;