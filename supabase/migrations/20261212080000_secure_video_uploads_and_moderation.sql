-- Secure all user-generated videos: private storage, explicit moderation, and claim-bound uploads.
ALTER TABLE public.video_posts
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS moderated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS moderated_at timestamptz,
  ADD COLUMN IF NOT EXISTS moderation_reason text,
  ADD COLUMN IF NOT EXISTS published_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS duration_seconds integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mime text NOT NULL DEFAULT 'video/mp4';

ALTER TABLE public.video_posts DROP CONSTRAINT IF EXISTS video_posts_status_check;
ALTER TABLE public.video_posts ADD CONSTRAINT video_posts_status_check
  CHECK (status IN ('pending','approved','rejected'));
ALTER TABLE public.video_posts DROP CONSTRAINT IF EXISTS video_posts_duration_seconds_check;
ALTER TABLE public.video_posts ADD CONSTRAINT video_posts_duration_seconds_check
  CHECK (duration_seconds BETWEEN 1 AND 300);
ALTER TABLE public.video_posts DROP CONSTRAINT IF EXISTS video_posts_mime_check;
ALTER TABLE public.video_posts ADD CONSTRAINT video_posts_mime_check
  CHECK (mime IN ('video/mp4','video/webm','video/quicktime'));
ALTER TABLE public.video_posts DROP CONSTRAINT IF EXISTS video_posts_moderation_state_check;
ALTER TABLE public.video_posts ADD CONSTRAINT video_posts_moderation_state_check
  CHECK (
    (status = 'pending' AND moderated_by IS NULL AND moderated_at IS NULL AND published_at IS NULL)
    OR (status = 'approved' AND moderated_by IS NOT NULL AND moderated_at IS NOT NULL AND published_at IS NOT NULL)
    OR (status = 'rejected' AND moderated_by IS NOT NULL AND moderated_at IS NOT NULL AND published_at IS NULL)
  );

CREATE INDEX IF NOT EXISTS video_posts_status_created_idx
  ON public.video_posts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS video_posts_user_status_created_idx
  ON public.video_posts(user_id, status, created_at DESC);

DROP TRIGGER IF EXISTS video_posts_sync_author ON public.video_posts;
CREATE OR REPLACE FUNCTION public.video_posts_sync_author()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_first_name text;
  v_last_name text;
  v_username text;
  v_avatar_url text;
  v_staff boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NULL OR auth.uid() <> NEW.user_id THEN
      RAISE EXCEPTION 'Vous ne pouvez publier qu’en votre propre nom.' USING ERRCODE = '42501';
    END IF;
    PERFORM private.take_limit('video_post_create', 3, interval '24 hours');
    IF NEW.storage_path !~ ('^' || auth.uid()::text || '/') OR NOT public.storage_path_allowed('product-videos', NEW.storage_path) THEN
      RAISE EXCEPTION 'Chemin vidéo invalide.' USING ERRCODE = '22023';
    END IF;
    IF NEW.mime NOT IN ('video/mp4','video/webm','video/quicktime') THEN
      RAISE EXCEPTION 'Format vidéo non autorisé.' USING ERRCODE = '22023';
    END IF;
    IF NEW.duration_seconds IS NULL OR NEW.duration_seconds < 1 OR NEW.duration_seconds > 300 THEN
      RAISE EXCEPTION 'La vidéo doit durer entre 1 et 300 secondes.' USING ERRCODE = '22023';
    END IF;
    NEW.status := 'pending';
    NEW.moderated_by := NULL;
    NEW.moderated_at := NULL;
    NEW.moderation_reason := NULL;
    NEW.published_at := NULL;
    NEW.updated_at := now();

    SELECT p.first_name, p.last_name, p.username, p.avatar_url
      INTO v_first_name, v_last_name, v_username, v_avatar_url
    FROM public.profiles p
    WHERE p.id = NEW.user_id;

    NEW.author_name := coalesce(
      nullif(btrim(concat_ws(' ', v_first_name, v_last_name)), ''),
      nullif(btrim(v_username), ''),
      'Membre VAlex'
    );
    NEW.author_avatar_url := nullif(btrim(v_avatar_url), '');

    IF NEW.shop_id IS NOT NULL
       AND NOT EXISTS (
         SELECT 1
         FROM public.shops s
         WHERE s.id = NEW.shop_id
           AND s.status = 'approved'
           AND s.is_active = true
           AND s.is_demo = false
           AND (
             s.owner_id = auth.uid()
             OR private.influencer_shop_has_permission(NEW.shop_id, 'media.manage')
           )
       ) THEN
      RAISE EXCEPTION 'Vous ne pouvez associer cette vidéo qu’à une boutique approuvée que vous êtes autorisé à gérer.' USING ERRCODE = '42501';
    END IF;
  ELSE
    v_staff := public.has_role(ARRAY['owner','admin','moderator']);
    IF auth.uid() IS NOT NULL AND auth.uid() <> OLD.user_id AND NOT v_staff THEN
      RAISE EXCEPTION 'Accès refusé.' USING ERRCODE = '42501';
    END IF;
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.storage_path IS DISTINCT FROM OLD.storage_path
       OR NEW.shop_id IS DISTINCT FROM OLD.shop_id
       OR NEW.mime IS DISTINCT FROM OLD.mime
       OR NEW.duration_seconds IS DISTINCT FROM OLD.duration_seconds THEN
      RAISE EXCEPTION 'Identité, boutique et fichier vidéo immuables.' USING ERRCODE = '42501';
    END IF;
    NEW.created_at := OLD.created_at;
    IF NOT v_staff THEN
      NEW.status := OLD.status;
      NEW.moderated_by := OLD.moderated_by;
      NEW.moderated_at := OLD.moderated_at;
      NEW.moderation_reason := OLD.moderation_reason;
      NEW.published_at := OLD.published_at;
      NEW.author_name := OLD.author_name;
      NEW.author_avatar_url := OLD.author_avatar_url;
    END IF;
    NEW.updated_at := now();
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER video_posts_sync_author
BEFORE INSERT OR UPDATE ON public.video_posts
FOR EACH ROW EXECUTE FUNCTION public.video_posts_sync_author();
REVOKE ALL ON FUNCTION public.video_posts_sync_author() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.video_posts_sync_author() TO authenticated;

DROP POLICY IF EXISTS video_posts_public_read ON public.video_posts;
DROP POLICY IF EXISTS video_posts_owner_insert ON public.video_posts;
DROP POLICY IF EXISTS video_posts_owner_update ON public.video_posts;
DROP POLICY IF EXISTS video_posts_owner_delete ON public.video_posts;

CREATE POLICY video_posts_public_read
ON public.video_posts FOR SELECT TO public
USING (
  (status = 'approved' AND published_at IS NOT NULL)
  OR user_id = auth.uid()
  OR (
    public.has_role(ARRAY['owner','admin','moderator'])
    AND public.current_aal() = 'aal2'
  )
);

CREATE POLICY video_posts_owner_insert
ON public.video_posts FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND status = 'pending'
  AND moderated_by IS NULL
  AND moderated_at IS NULL
  AND moderation_reason IS NULL
  AND published_at IS NULL
  AND storage_path LIKE auth.uid()::text || '/%'
  AND duration_seconds BETWEEN 1 AND 300
  AND mime IN ('video/mp4','video/webm','video/quicktime')
);

CREATE POLICY video_posts_owner_update
ON public.video_posts FOR UPDATE TO authenticated
USING (user_id = auth.uid() AND status = 'pending')
WITH CHECK (
  user_id = auth.uid()
  AND status = 'pending'
  AND moderated_by IS NULL
  AND moderated_at IS NULL
  AND moderation_reason IS NULL
  AND published_at IS NULL
  AND storage_path LIKE auth.uid()::text || '/%'
);

CREATE POLICY video_posts_owner_delete
ON public.video_posts FOR DELETE TO authenticated
USING (user_id = auth.uid() AND status = 'pending');

CREATE OR REPLACE FUNCTION public.enforce_product_video_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.video_path IS NOT NULL AND NOT EXISTS (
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
  ELSIF NEW.video_path IS DISTINCT FROM OLD.video_path AND NEW.video_path IS NOT NULL THEN
    IF NOT EXISTS (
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
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS products_video_path_moderation ON public.products;
CREATE TRIGGER products_video_path_moderation
BEFORE INSERT OR UPDATE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.enforce_product_video_moderation();

REVOKE ALL ON FUNCTION public.enforce_product_video_moderation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_product_video_moderation() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_video_post_decide(
  p_post_id uuid,
  p_approve boolean,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid;
  v_post public.video_posts%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
  v_status text;
BEGIN
  v_actor := public.require_role(ARRAY['owner','admin','moderator'], true);
  IF p_post_id IS NULL OR p_approve IS NULL THEN
    RAISE EXCEPTION 'Décision de modération invalide.' USING ERRCODE = '22023';
  END IF;
  IF NOT p_approve AND (v_reason IS NULL OR length(v_reason) < 5 OR length(v_reason) > 500) THEN
    RAISE EXCEPTION 'Un motif de refus de 5 à 500 caractères est obligatoire.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_post
  FROM public.video_posts
  WHERE id = p_post_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Publication vidéo introuvable.'; END IF;
  IF v_post.status <> 'pending' THEN RAISE EXCEPTION 'Cette vidéo a déjà été traitée.'; END IF;

  v_status := CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END;
  UPDATE public.video_posts
  SET status = v_status,
      moderated_by = v_actor,
      moderated_at = now(),
      moderation_reason = CASE WHEN p_approve THEN NULL ELSE v_reason END,
      published_at = CASE WHEN p_approve THEN now() ELSE NULL END,
      updated_at = now()
  WHERE id = p_post_id;

  RETURN jsonb_build_object('ok', true, 'id', p_post_id, 'status', v_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_video_post_decide(uuid,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_video_post_decide(uuid,boolean,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_read_product_video_object(p_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
  SELECT coalesce(
    EXISTS (
      SELECT 1
      FROM public.video_posts vp
      WHERE vp.storage_path = p_path
        AND (
          (vp.status = 'approved' AND vp.published_at IS NOT NULL)
          OR (vp.user_id = auth.uid() AND vp.status = 'pending')
          OR (
            vp.status IN ('pending','approved')
            AND public.has_role(ARRAY['owner','admin','moderator'])
            AND public.current_aal() = 'aal2'
          )
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.media_assets ma
      LEFT JOIN public.products p ON p.id = ma.product_id
      LEFT JOIN public.shops s ON s.id = ma.shop_id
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
            ma.uploaded_by = auth.uid()
            AND ma.status IN ('pending','approved','quarantined')
          )
          OR (
            public.owns_shop(ma.shop_id)
            AND ma.status IN ('pending','approved','quarantined')
          )
          OR (
            private.influencer_shop_has_permission(ma.shop_id, 'media.manage')
            AND ma.status IN ('pending','approved','quarantined')
          )
          OR (
            public.has_role(ARRAY['owner','admin','moderator'])
            AND public.current_aal() = 'aal2'
            AND ma.status IN ('pending','approved','quarantined')
          )
        )
    ),
    false
  );
$function$;

REVOKE ALL ON FUNCTION public.can_read_product_video_object(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_product_video_object(text) TO anon, authenticated;

-- Product videos are no longer a public bucket. Signed URLs are available only
-- when the object is an approved public post/product video or belongs to its owner/staff.
UPDATE storage.buckets
SET public = false,
    file_size_limit = 31457280,
    allowed_mime_types = ARRAY['video/mp4','video/webm','video/quicktime']::text[]
WHERE id = 'product-videos';

DROP POLICY IF EXISTS "fichiers: lecture publique" ON storage.objects;
CREATE POLICY "fichiers: lecture publique"
ON storage.objects FOR SELECT TO public
USING (bucket_id = ANY (ARRAY['shop-logos','product-images']::text[]));

DROP POLICY IF EXISTS "fichiers: envoi dans son dossier" ON storage.objects;
DROP POLICY IF EXISTS "fichiers: modif dans son dossier" ON storage.objects;
DROP POLICY IF EXISTS "fichiers: suppression dans son dossier" ON storage.objects;

CREATE POLICY product_videos_select_authorized
ON storage.objects FOR SELECT TO public
USING (bucket_id = 'product-videos' AND public.can_read_product_video_object(name));

CREATE POLICY product_videos_insert_claimed
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'product-videos'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.storage_path_allowed('product-videos', name)
  AND coalesce((metadata->>'size')::bigint, 0) BETWEEN 1 AND 31457280
  AND lower(coalesce(metadata->>'mimetype','')) IN ('video/mp4','video/webm','video/quicktime')
  AND (
    EXISTS (
      SELECT 1 FROM public.video_posts vp
      WHERE vp.storage_path = name
        AND vp.user_id = auth.uid()
        AND vp.status = 'pending'
        AND vp.mime = lower(metadata->>'mimetype')
    )
    OR EXISTS (
      SELECT 1 FROM public.media_assets ma
      WHERE ma.bucket = 'product-videos'
        AND ma.storage_path = name
        AND ma.uploaded_by = auth.uid()
        AND ma.kind = 'video'
        AND ma.status = 'pending'
        AND ma.deleted_at IS NULL
        AND ma.mime = lower(metadata->>'mimetype')
        AND ma.bytes <= 31457280
        AND ma.duration_seconds BETWEEN 1 AND 300
        AND (
          public.owns_shop(ma.shop_id)
          OR private.influencer_shop_has_permission(ma.shop_id, 'media.manage')
        )
    )
  )
);

CREATE POLICY product_videos_delete_pending_owner
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'product-videos'
  AND (
    EXISTS (
      SELECT 1 FROM public.video_posts vp
      WHERE vp.storage_path = name
        AND vp.user_id = auth.uid()
        AND vp.status = 'pending'
    )
    OR EXISTS (
      SELECT 1 FROM public.media_assets ma
      WHERE ma.bucket = 'product-videos'
        AND ma.storage_path = name
        AND ma.uploaded_by = auth.uid()
        AND ma.status IN ('pending','quarantined')
        AND ma.deleted_at IS NULL
    )
    OR (
      public.has_role(ARRAY['owner','admin','moderator'])
      AND public.current_aal() = 'aal2'
    )
  )
);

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
    bucket = ANY (ARRAY['product-images','media-staging','product-videos']::text[])
    AND private.influencer_shop_has_permission(shop_id, 'media.manage')
  )
);

CREATE OR REPLACE FUNCTION public.storage_claim(p_shop uuid, p_product uuid, p_bucket text, p_path text, p_mime text, p_bytes bigint, p_sha256 text DEFAULT NULL::text, p_width integer DEFAULT NULL::integer, p_height integer DEFAULT NULL::integer, p_duration_seconds integer DEFAULT NULL::integer)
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
  ELSIF v_delegate AND p_bucket NOT IN ('media-staging', 'product-videos') THEN
    RAISE EXCEPTION 'Un influenceur ne peut televerser que des images privees a rattacher a un produit.';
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
$function$
;
CREATE OR REPLACE FUNCTION public.storage_release(p_asset uuid, p_reason text DEFAULT NULL::text, p_status text DEFAULT 'deleted'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  a record;
  v_day date;
  v_delegate boolean := false;
BEGIN
  IF p_status NOT IN ('rejected','deleted') THEN
    RAISE EXCEPTION 'Statut de retrait inconnu.';
  END IF;

  SELECT * INTO a FROM public.media_assets WHERE id = p_asset FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'Media introuvable.'; END IF;

  v_delegate := a.uploaded_by = auth.uid()
    AND private.influencer_shop_has_permission(a.shop_id, 'media.manage');
  IF NOT (
    public.owns_shop(a.shop_id)
    OR (
      public.has_role(ARRAY['owner','admin','moderator'])
      AND public.current_aal() = 'aal2'
    )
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
      reviewed_by = CASE WHEN public.has_role(ARRAY['owner','admin','moderator']) AND public.current_aal() = 'aal2' THEN auth.uid() ELSE reviewed_by END,
      reviewed_at = CASE WHEN public.has_role(ARRAY['owner','admin','moderator']) AND public.current_aal() = 'aal2' THEN now() ELSE reviewed_at END,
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
$function$
;

COMMENT ON TABLE public.video_posts IS
  'User videos are private until a staff member with MFA explicitly approves them.';
COMMENT ON FUNCTION public.admin_video_post_decide(uuid,boolean,text) IS
  'MFA-protected staff decision for a standalone video post; rejected posts remain private.';
COMMENT ON FUNCTION public.can_read_product_video_object(text) IS
  'Storage read gate for product-videos: approved public videos, owner/delegate previews, or MFA staff previews only.';
COMMENT ON FUNCTION public.storage_claim(uuid,uuid,text,text,text,bigint,text,integer,integer,integer) IS
  'Creates quota-bound pending media claims; authorized shop media managers may claim product video uploads.';
COMMENT ON FUNCTION public.storage_release(uuid,text,text) IS
  'Releases media quota and records review/removal for shop owners, delegated media managers, and MFA staff.';
