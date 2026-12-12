BEGIN;

-- The bucket is private: public access is granted only through the RLS helper below.
UPDATE storage.buckets
SET public = false,
    file_size_limit = 31457280,
    allowed_mime_types = ARRAY['video/mp4','video/webm','video/quicktime']
WHERE id = 'product-videos';

-- Standalone videos must carry server-validated metadata before the object can be uploaded.
ALTER TABLE public.video_posts
  ADD COLUMN IF NOT EXISTS mime text NOT NULL DEFAULT 'video/mp4',
  ADD COLUMN IF NOT EXISTS duration_seconds integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.video_posts'::regclass
      AND conname = 'video_posts_mime_check'
  ) THEN
    ALTER TABLE public.video_posts
      ADD CONSTRAINT video_posts_mime_check
      CHECK (mime IN ('video/mp4','video/webm','video/quicktime'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.video_posts'::regclass
      AND conname = 'video_posts_duration_check'
  ) THEN
    ALTER TABLE public.video_posts
      ADD CONSTRAINT video_posts_duration_check
      CHECK (duration_seconds BETWEEN 1 AND 300);
  END IF;
END
$constraints$;

-- Keep the existing author/shop integrity trigger, but pin its search path and
-- prevent callers from invoking a trigger-only function as a public RPC.
ALTER FUNCTION public.video_posts_sync_author()
  SET search_path = pg_catalog, public, auth, private, pg_temp;
REVOKE ALL ON FUNCTION public.video_posts_sync_author() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.video_posts_sync_author() TO authenticated;

-- Inserts are always pending. Content owners can edit only pending metadata;
-- only an MFA-verified moderator can change moderation fields.
CREATE OR REPLACE FUNCTION public.video_posts_guard_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NULL OR NEW.user_id IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'Publication vidéo non autorisée.' USING ERRCODE = '42501';
    END IF;

    NEW.mime := lower(trim(coalesce(NEW.mime, '')));
    IF NEW.mime NOT IN ('video/mp4','video/webm','video/quicktime') THEN
      RAISE EXCEPTION 'Format vidéo non autorisé.' USING ERRCODE = '22023';
    END IF;
    IF NEW.duration_seconds IS NULL OR NEW.duration_seconds NOT BETWEEN 1 AND 300 THEN
      RAISE EXCEPTION 'La vidéo doit durer entre 1 et 300 secondes.' USING ERRCODE = '22023';
    END IF;
    IF NEW.storage_path IS NULL
       OR split_part(NEW.storage_path, '/', 1) <> v_uid::text
       OR NOT public.storage_path_allowed('product-videos', NEW.storage_path) THEN
      RAISE EXCEPTION 'Chemin vidéo invalide.' USING ERRCODE = '42501';
    END IF;

    PERFORM private.take_limit('video_posts', 3, interval '24 hours');

    NEW.moderation_status := 'pending';
    NEW.moderated_by := NULL;
    NEW.moderated_at := NULL;
    NEW.moderation_note := NULL;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.shop_id IS DISTINCT FROM OLD.shop_id
     OR NEW.storage_path IS DISTINCT FROM OLD.storage_path
     OR NEW.mime IS DISTINCT FROM OLD.mime
     OR NEW.duration_seconds IS DISTINCT FROM OLD.duration_seconds
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Les informations techniques et le propriétaire de la vidéo sont immuables.' USING ERRCODE = '42501';
  END IF;

  IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status
     OR NEW.moderated_by IS DISTINCT FROM OLD.moderated_by
     OR NEW.moderated_at IS DISTINCT FROM OLD.moderated_at
     OR NEW.moderation_note IS DISTINCT FROM OLD.moderation_note THEN
    PERFORM public.require_role(ARRAY['owner','admin','moderator'], true);
    IF NEW.moderation_status NOT IN ('published','rejected','quarantined') THEN
      RAISE EXCEPTION 'Décision de modération invalide.' USING ERRCODE = '22023';
    END IF;
    IF NEW.moderation_status IN ('rejected','quarantined')
       AND char_length(btrim(coalesce(NEW.moderation_note,''))) NOT BETWEEN 10 AND 500 THEN
      RAISE EXCEPTION 'Une justification de 10 à 500 caractères est obligatoire.' USING ERRCODE = '22023';
    END IF;
    NEW.moderated_by := v_uid;
    NEW.moderated_at := now();
  ELSE
    NEW.moderation_status := OLD.moderation_status;
    NEW.moderated_by := OLD.moderated_by;
    NEW.moderated_at := OLD.moderated_at;
    NEW.moderation_note := OLD.moderation_note;
  END IF;

  NEW.author_name := OLD.author_name;
  NEW.author_avatar_url := OLD.author_avatar_url;
  NEW.updated_at := now();
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION public.video_posts_guard_moderation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.video_posts_guard_moderation() TO authenticated;

-- Restrict public reads to published posts and staff queue access to MFA sessions.
DROP POLICY IF EXISTS video_posts_public_read ON public.video_posts;
DROP POLICY IF EXISTS video_posts_owner_read ON public.video_posts;
DROP POLICY IF EXISTS video_posts_admin_read ON public.video_posts;
DROP POLICY IF EXISTS video_posts_admin_update ON public.video_posts;
DROP POLICY IF EXISTS video_posts_owner_insert ON public.video_posts;
DROP POLICY IF EXISTS video_posts_owner_update ON public.video_posts;
DROP POLICY IF EXISTS video_posts_owner_delete ON public.video_posts;

CREATE POLICY video_posts_public_read
ON public.video_posts FOR SELECT TO anon, authenticated
USING (moderation_status = 'published');

CREATE POLICY video_posts_owner_read
ON public.video_posts FOR SELECT TO authenticated
USING (user_id = auth.uid());

CREATE POLICY video_posts_admin_read
ON public.video_posts FOR SELECT TO authenticated
USING (
  public.has_role(ARRAY['owner','admin','moderator'])
  AND public.current_aal() = 'aal2'
);

CREATE POLICY video_posts_owner_insert
ON public.video_posts FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND moderation_status = 'pending'
  AND moderated_by IS NULL
  AND moderated_at IS NULL
  AND moderation_note IS NULL
);

CREATE POLICY video_posts_owner_update
ON public.video_posts FOR UPDATE TO authenticated
USING (user_id = auth.uid() AND moderation_status = 'pending')
WITH CHECK (user_id = auth.uid() AND moderation_status = 'pending');

CREATE POLICY video_posts_owner_delete
ON public.video_posts FOR DELETE TO authenticated
USING (user_id = auth.uid());

-- The decision RPC is the only path for moderators to publish/reject a post.
CREATE OR REPLACE FUNCTION public.admin_video_post_decide(
  p_post_id uuid,
  p_approved boolean,
  p_reason text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid;
  v_status text;
  v_reason text := nullif(btrim(p_reason), '');
BEGIN
  v_actor := public.require_role(ARRAY['owner','admin','moderator'], true);

  SELECT moderation_status INTO v_status
  FROM public.video_posts
  WHERE id = p_post_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Publication vidéo introuvable.' USING ERRCODE = 'P0002';
  END IF;

  IF v_status <> 'pending' THEN
    IF (p_approved AND v_status = 'published')
       OR (NOT p_approved AND v_status = 'rejected') THEN
      RETURN v_status;
    END IF;
    RAISE EXCEPTION 'Cette vidéo a déjà été traitée.' USING ERRCODE = '55000';
  END IF;

  IF NOT p_approved AND (v_reason IS NULL OR char_length(v_reason) NOT BETWEEN 10 AND 500) THEN
    RAISE EXCEPTION 'Une justification de refus de 10 à 500 caractères est obligatoire.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.video_posts
  SET moderation_status = CASE WHEN p_approved THEN 'published' ELSE 'rejected' END,
      moderation_note = CASE WHEN p_approved THEN NULL ELSE v_reason END
  WHERE id = p_post_id;

  RETURN CASE WHEN p_approved THEN 'published' ELSE 'rejected' END;
END
$function$;

REVOKE ALL ON FUNCTION public.admin_video_post_decide(uuid,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_video_post_decide(uuid,boolean,text) TO authenticated;

-- Product video paths cannot be set by a seller until the exact asset is approved.
CREATE OR REPLACE FUNCTION public.enforce_product_video_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
BEGIN
  IF NEW.video_path IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.video_path IS DISTINCT FROM OLD.video_path)
     AND NOT EXISTS (
       SELECT 1
       FROM public.media_assets ma
       WHERE ma.bucket = 'product-videos'
         AND ma.kind = 'video'
         AND ma.storage_path = NEW.video_path
         AND ma.product_id = NEW.id
         AND ma.shop_id = NEW.shop_id
         AND ma.status = 'approved'
         AND ma.deleted_at IS NULL
     ) THEN
    RAISE EXCEPTION 'Une vidéo produit doit être approuvée avant publication.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS products_video_path_moderation ON public.products;
CREATE TRIGGER products_video_path_moderation
BEFORE INSERT OR UPDATE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.enforce_product_video_moderation();

REVOKE ALL ON FUNCTION public.enforce_product_video_moderation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_product_video_moderation() TO authenticated;

-- A private-bucket SELECT gate for both standalone posts and product videos.
CREATE OR REPLACE FUNCTION public.can_read_product_video_object(p_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
  SELECT
    EXISTS (
      SELECT 1
      FROM public.video_posts vp
      WHERE vp.storage_path = p_path
        AND (
          vp.moderation_status = 'published'
          OR (
            vp.user_id = auth.uid()
            AND vp.moderation_status IN ('pending','quarantined')
          )
          OR (
            public.has_role(ARRAY['owner','admin','moderator'])
            AND public.current_aal() = 'aal2'
          )
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.media_assets ma
      JOIN public.products p ON p.id = ma.product_id
      JOIN public.shops s ON s.id = ma.shop_id
      WHERE ma.bucket = 'product-videos'
        AND ma.storage_path = p_path
        AND ma.kind = 'video'
        AND ma.deleted_at IS NULL
        AND (
          (
            ma.status = 'approved'
            AND p.video_path = p_path
            AND p.status = 'published'
            AND s.status = 'approved'
            AND s.is_active = true
          )
          OR (
            ma.status IN ('pending','quarantined')
            AND (
              ma.uploaded_by = auth.uid()
              OR public.owns_shop(ma.shop_id)
              OR private.influencer_shop_has_permission(ma.shop_id, 'media.manage')
              OR (
                public.has_role(ARRAY['owner','admin','moderator'])
                AND public.current_aal() = 'aal2'
              )
            )
          )
        )
    );
$function$;

REVOKE ALL ON FUNCTION public.can_read_product_video_object(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_product_video_object(text) TO anon, authenticated;

-- Only approved product images and shop logos remain publicly readable.
DROP POLICY IF EXISTS "fichiers: lecture publique" ON storage.objects;
CREATE POLICY "fichiers: lecture publique"
ON storage.objects FOR SELECT TO public
USING (bucket_id = ANY (ARRAY['shop-logos','product-images']));

-- Remove the old broad product-videos upload/update/delete policies.
DROP POLICY IF EXISTS "fichiers: envoi dans son dossier" ON storage.objects;
DROP POLICY IF EXISTS "fichiers: modif dans son dossier" ON storage.objects;
DROP POLICY IF EXISTS "fichiers: suppression dans son dossier" ON storage.objects;

DROP POLICY IF EXISTS product_videos_select_authorized ON storage.objects;
CREATE POLICY product_videos_select_authorized
ON storage.objects FOR SELECT TO public
USING (
  bucket_id = 'product-videos'
  AND public.can_read_product_video_object(name)
);

DROP POLICY IF EXISTS product_videos_insert_claimed ON storage.objects;
CREATE POLICY product_videos_insert_claimed
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'product-videos'
  AND (
    EXISTS (
      SELECT 1
      FROM public.video_posts vp
      WHERE vp.user_id = auth.uid()
        AND vp.storage_path = name
        AND vp.moderation_status = 'pending'
        AND vp.mime = lower(coalesce(metadata->>'mimetype',''))
        AND vp.duration_seconds BETWEEN 1 AND 300
    )
    OR EXISTS (
      SELECT 1
      FROM public.media_assets ma
      WHERE ma.bucket = 'product-videos'
        AND ma.storage_path = name
        AND ma.uploaded_by = auth.uid()
        AND ma.kind = 'video'
        AND ma.status = 'pending'
        AND ma.mime = lower(coalesce(metadata->>'mimetype',''))
        AND ma.bytes = coalesce(nullif(metadata->>'size','')::bigint,0)
        AND ma.duration_seconds BETWEEN 1 AND 300
        AND (
          public.owns_shop(ma.shop_id)
          OR private.influencer_shop_has_permission(ma.shop_id,'media.manage')
        )
    )
  )
);

DROP POLICY IF EXISTS product_videos_delete_pending_owner ON storage.objects;
CREATE POLICY product_videos_delete_pending_owner
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'product-videos'
  AND (
    EXISTS (
      SELECT 1 FROM public.video_posts vp
      WHERE vp.storage_path = name
        AND vp.user_id = auth.uid()
        AND vp.moderation_status = 'pending'
    )
    OR EXISTS (
      SELECT 1 FROM public.media_assets ma
      WHERE ma.bucket = 'product-videos'
        AND ma.storage_path = name
        AND ma.uploaded_by = auth.uid()
        AND ma.status = 'pending'
    )
    OR (
      public.has_role(ARRAY['owner','admin','moderator'])
      AND public.current_aal() = 'aal2'
    )
  )
);

-- Owners and delegated media managers can read their own assets. Staff access
-- to pending/quarantined media requires MFA.
DROP POLICY IF EXISTS media_assets_owner_or_delegated_read ON public.media_assets;
CREATE POLICY media_assets_owner_or_delegated_read
ON public.media_assets FOR SELECT TO authenticated
USING (
  public.owns_shop(shop_id)
  OR (
    public.has_role(ARRAY['owner','admin','moderator'])
    AND public.current_aal() = 'aal2'
  )
  OR (
    uploaded_by = auth.uid()
    AND bucket IN ('product-images','media-staging','product-videos')
    AND private.influencer_shop_has_permission(shop_id,'media.manage')
  )
);

-- Allow delegated shop media managers to claim/release product videos, and
-- require MFA when staff performs a moderation release.
CREATE OR REPLACE FUNCTION public.storage_claim(
  p_shop uuid,
  p_product uuid,
  p_bucket text,
  p_path text,
  p_mime text,
  p_bytes bigint,
  p_sha256 text DEFAULT NULL::text,
  p_width integer DEFAULT NULL::integer,
  p_height integer DEFAULT NULL::integer,
  p_duration_seconds integer DEFAULT NULL::integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  pol record;
  v_kind text;
  v_usage record;
  v_total bigint;
  v_media_count integer;
  v_id uuid;
  v_today date := current_date;
  v_owner boolean := false;
  v_delegate boolean := false;
BEGIN
  IF me IS NULL THEN
    SELECT owner_id INTO me FROM public.shops WHERE id = p_shop;
    IF me IS NULL THEN RAISE EXCEPTION 'Boutique introuvable.'; END IF;
    v_owner := true;
  ELSE
    v_owner := public.owns_shop(p_shop);
    IF NOT v_owner THEN
      v_delegate := private.influencer_shop_has_permission(p_shop, 'media.manage');
      IF NOT v_delegate
         OR p_bucket NOT IN ('product-images', 'media-staging', 'product-videos')
         OR (p_product IS NULL AND p_bucket <> 'media-staging') THEN
        RAISE EXCEPTION 'Acces refuse.';
      END IF;
    END IF;
  END IF;

  IF p_bucket NOT IN ('product-images','product-videos','shop-logos','media-staging','relay-photos','id-docs','courier-docs') THEN
    RAISE EXCEPTION 'Bucket inconnu.';
  END IF;
  IF NOT public.storage_path_allowed(p_bucket, p_path) THEN
    RAISE EXCEPTION 'Chemin ou extension interdite.';
  END IF;
  IF v_delegate AND split_part(trim(p_path), '/', 1) <> me::text THEN
    RAISE EXCEPTION 'Un influenceur doit televerser dans son propre dossier.';
  END IF;

  v_kind := public.storage_mime_kind(p_bucket, p_mime);
  IF v_kind IS NULL THEN RAISE EXCEPTION 'Type de fichier refuse.'; END IF;
  IF p_bytes IS NULL OR p_bytes <= 0 THEN RAISE EXCEPTION 'Taille de fichier invalide.'; END IF;

  SELECT * INTO pol FROM public.storage_quota_policies WHERE id = 'default' AND active;
  IF pol.id IS NULL THEN RAISE EXCEPTION 'Quotas de stockage indisponibles.'; END IF;
  IF v_kind = 'image' AND p_bytes > pol.max_image_bytes THEN
    RAISE EXCEPTION 'Image trop volumineuse (maximum % octets).', pol.max_image_bytes;
  ELSIF v_kind = 'video' AND p_bytes > pol.max_video_bytes THEN
    RAISE EXCEPTION 'Video trop volumineuse (maximum % octets).', pol.max_video_bytes;
  ELSIF v_kind = 'doc' AND p_bytes > pol.max_doc_bytes THEN
    RAISE EXCEPTION 'Document trop volumineux (maximum % octets).', pol.max_doc_bytes;
  END IF;
  IF v_kind = 'video' THEN
    IF p_duration_seconds IS NULL OR p_duration_seconds <= 0 THEN
      RAISE EXCEPTION 'Duree video requise.';
    END IF;
    IF p_duration_seconds > pol.max_video_seconds THEN
      RAISE EXCEPTION 'Video trop longue (maximum % secondes).', pol.max_video_seconds;
    END IF;
  END IF;

  IF p_product IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = p_product AND shop_id = p_shop) THEN
      RAISE EXCEPTION 'Produit hors de cette boutique.';
    END IF;
  ELSIF v_delegate AND p_bucket <> 'media-staging' THEN
    RAISE EXCEPTION 'Un influenceur ne peut televerser que des medias rattaches a un produit.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('storage:' || p_shop::text));
  IF p_product IS NOT NULL THEN
    SELECT count(*) INTO v_media_count
    FROM public.media_assets
    WHERE product_id = p_product AND status NOT IN ('rejected','deleted');
    IF v_media_count >= pol.max_media_per_product THEN
      RAISE EXCEPTION 'Nombre maximal de medias atteint pour ce produit.';
    END IF;
  END IF;

  INSERT INTO public.storage_usage(shop_id, media_date)
  VALUES (p_shop, v_today)
  ON CONFLICT (shop_id, media_date) DO NOTHING;

  SELECT * INTO v_usage
  FROM public.storage_usage
  WHERE shop_id = p_shop AND media_date = v_today
  FOR UPDATE;

  IF v_kind = 'image' AND v_usage.images_count >= pol.max_images_per_day THEN
    RAISE EXCEPTION 'Quota quotidien d images atteint.';
  END IF;
  IF v_kind = 'video' AND v_usage.videos_count >= pol.max_videos_per_day THEN
    RAISE EXCEPTION 'Quota quotidien de videos atteint.';
  END IF;

  SELECT coalesce(sum(bytes_used), 0) INTO v_total
  FROM public.storage_usage WHERE shop_id = p_shop;
  IF v_total + p_bytes > pol.max_shop_bytes THEN
    RAISE EXCEPTION 'Volume maximal de la boutique atteint.';
  END IF;

  INSERT INTO public.media_assets(
    shop_id, product_id, uploaded_by, bucket, storage_path, mime, bytes,
    kind, sha256, width, height, duration_seconds
  )
  VALUES (
    p_shop, p_product, me, p_bucket, trim(p_path), lower(p_mime), p_bytes,
    v_kind, nullif(trim(p_sha256), ''), p_width, p_height, p_duration_seconds
  )
  RETURNING id INTO v_id;

  UPDATE public.storage_usage
  SET images_count = images_count + CASE WHEN v_kind = 'image' THEN 1 ELSE 0 END,
      videos_count = videos_count + CASE WHEN v_kind = 'video' THEN 1 ELSE 0 END,
      bytes_used = bytes_used + p_bytes,
      updated_at = now()
  WHERE shop_id = p_shop AND media_date = v_today;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.storage_release(
  p_asset uuid,
  p_reason text DEFAULT NULL::text,
  p_status text DEFAULT 'deleted'::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  a record;
  v_day date;
  v_delegate boolean := false;
  v_staff boolean := false;
BEGIN
  IF p_status NOT IN ('rejected','deleted') THEN
    RAISE EXCEPTION 'Statut de retrait inconnu.';
  END IF;

  SELECT * INTO a FROM public.media_assets WHERE id = p_asset FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'Media introuvable.'; END IF;

  v_delegate := a.uploaded_by = auth.uid()
    AND private.influencer_shop_has_permission(a.shop_id, 'media.manage');
  v_staff := public.has_role(ARRAY['owner','admin','moderator'])
    AND public.current_aal() = 'aal2';

  IF NOT (
    public.owns_shop(a.shop_id)
    OR v_staff
    OR (
      v_delegate
      AND (
        a.bucket = 'media-staging'
        OR (a.bucket IN ('product-images','product-videos') AND a.product_id IS NOT NULL)
      )
    )
  ) THEN
    RAISE EXCEPTION 'Acces refuse.';
  END IF;

  IF a.status IN ('rejected','deleted') THEN RETURN a.id; END IF;

  UPDATE public.media_assets
  SET status = p_status,
      deleted_at = CASE WHEN p_status = 'deleted' THEN now() ELSE deleted_at END,
      reviewed_by = CASE WHEN v_staff THEN auth.uid() ELSE reviewed_by END,
      reviewed_at = CASE WHEN v_staff THEN now() ELSE reviewed_at END,
      review_note = coalesce(nullif(trim(p_reason), ''), review_note)
  WHERE id = a.id;

  v_day := a.created_at::date;
  UPDATE public.storage_usage
  SET images_count = greatest(images_count - CASE WHEN a.kind = 'image' THEN 1 ELSE 0 END, 0),
      videos_count = greatest(videos_count - CASE WHEN a.kind = 'video' THEN 1 ELSE 0 END, 0),
      bytes_used = greatest(bytes_used - a.bytes, 0),
      updated_at = now()
  WHERE shop_id = a.shop_id AND media_date = v_day;

  RETURN a.id;
END;
$function$;

COMMIT;
