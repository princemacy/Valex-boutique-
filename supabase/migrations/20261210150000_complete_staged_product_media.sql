-- Complete the private media staging lifecycle for product images.
-- A seller or delegated media manager may reserve an unbound private image first,
-- then attach it to a product once the product row exists. Public promotion remains
-- an explicit staff AAL2 action through valex-media-moderation.

CREATE OR REPLACE FUNCTION public.storage_claim(
  p_shop uuid,
  p_product uuid,
  p_bucket text,
  p_path text,
  p_mime text,
  p_bytes bigint,
  p_sha256 text DEFAULT NULL,
  p_width integer DEFAULT NULL,
  p_height integer DEFAULT NULL,
  p_duration_seconds integer DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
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
         OR p_bucket NOT IN ('product-images', 'media-staging')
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
$$;

CREATE OR REPLACE FUNCTION public.storage_set_publish_bucket(p_asset uuid, p_bucket text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  a record;
  v_owner boolean := false;
  v_delegate boolean := false;
BEGIN
  IF p_bucket NOT IN ('product-images','shop-logos') THEN
    RAISE EXCEPTION 'Bucket de publication invalide.';
  END IF;

  SELECT * INTO a FROM public.media_assets WHERE id = p_asset FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'Media introuvable.'; END IF;

  v_owner := public.owns_shop(a.shop_id) OR public.is_owner() OR public.is_moderator();
  v_delegate := a.uploaded_by = auth.uid()
    AND private.influencer_shop_has_permission(a.shop_id, 'media.manage');

  IF NOT v_owner AND NOT v_delegate THEN RAISE EXCEPTION 'Acces refuse.'; END IF;
  IF v_delegate AND NOT v_owner AND p_bucket <> 'product-images' THEN
    RAISE EXCEPTION 'Un influenceur ne peut publier que des images produit.';
  END IF;
  IF a.bucket <> 'media-staging' OR a.status NOT IN ('pending','quarantined') OR a.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Media non staged.';
  END IF;
  IF v_delegate AND a.kind <> 'image' THEN
    RAISE EXCEPTION 'Un influenceur ne peut rattacher que des images produit.';
  END IF;

  UPDATE public.media_assets SET publish_bucket = p_bucket WHERE id = p_asset;
END;
$$;

CREATE OR REPLACE FUNCTION public.storage_release(
  p_asset uuid,
  p_reason text DEFAULT NULL,
  p_status text DEFAULT 'deleted'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $release$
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
    OR public.is_owner()
    OR public.is_moderator()
    OR (
      v_delegate
      AND (
        a.bucket = 'media-staging'
        OR (a.bucket = 'product-images' AND a.product_id IS NOT NULL)
      )
    )
  ) THEN
    RAISE EXCEPTION 'Acces refuse.';
  END IF;

  IF a.status IN ('rejected','deleted') THEN RETURN a.id; END IF;

  UPDATE public.media_assets
  SET status = p_status,
      deleted_at = CASE WHEN p_status = 'deleted' THEN now() ELSE deleted_at END,
      reviewed_by = CASE WHEN public.is_owner() OR public.is_moderator() THEN auth.uid() ELSE reviewed_by END,
      reviewed_at = CASE WHEN public.is_owner() OR public.is_moderator() THEN now() ELSE reviewed_at END,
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
$release$;

REVOKE ALL ON FUNCTION public.storage_release(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.storage_release(uuid,text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.storage_attach_product(p_asset uuid, p_product uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  a record;
  v_product record;
  pol record;
  v_owner boolean := false;
  v_delegate boolean := false;
  v_count integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentification requise.'; END IF;

  SELECT * INTO a FROM public.media_assets WHERE id = p_asset FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'Media introuvable.'; END IF;
  IF a.bucket <> 'media-staging' OR a.status NOT IN ('pending','quarantined')
     OR a.deleted_at IS NOT NULL OR a.kind <> 'image'
     OR (a.publish_bucket IS NOT NULL AND a.publish_bucket <> 'product-images') THEN
    RAISE EXCEPTION 'Media prive non disponible pour rattachement.';
  END IF;
  IF a.product_id IS NOT NULL AND a.product_id <> p_product THEN
    RAISE EXCEPTION 'Media deja rattache a un autre produit.';
  END IF;

  SELECT id, shop_id, status INTO v_product
  FROM public.products WHERE id = p_product;
  IF v_product.id IS NULL OR v_product.shop_id <> a.shop_id THEN
    RAISE EXCEPTION 'Produit hors de cette boutique.';
  END IF;

  v_owner := public.owns_shop(a.shop_id) OR public.is_owner() OR public.is_moderator();
  v_delegate := a.uploaded_by = auth.uid()
    AND private.influencer_shop_has_permission(a.shop_id, 'media.manage');
  IF NOT v_owner AND NOT v_delegate THEN RAISE EXCEPTION 'Acces refuse.'; END IF;

  IF a.product_id = p_product THEN RETURN a.id; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('storage:' || a.shop_id::text));
  SELECT * INTO pol FROM public.storage_quota_policies WHERE id = 'default' AND active;
  IF pol.id IS NULL THEN RAISE EXCEPTION 'Quotas de stockage indisponibles.'; END IF;
  SELECT count(*) INTO v_count
  FROM public.media_assets
  WHERE product_id = p_product AND status NOT IN ('rejected','deleted') AND id <> a.id;
  IF v_count >= pol.max_media_per_product THEN
    RAISE EXCEPTION 'Nombre maximal de medias atteint pour ce produit.';
  END IF;

  UPDATE public.media_assets
  SET product_id = p_product,
      publish_bucket = coalesce(publish_bucket, 'product-images')
  WHERE id = a.id;

  -- If a published product has no other approved/public image, keep it out
  -- of the public catalog until this newly attached image passes moderation.
  IF v_product.status = 'published' AND NOT EXISTS (
    SELECT 1
    FROM public.product_images pi
    LEFT JOIN public.media_assets existing
      ON existing.shop_id = a.shop_id AND existing.storage_path = pi.storage_path
    WHERE pi.product_id = p_product
      AND (
        existing.id IS NULL
        OR (existing.bucket = 'product-images' AND existing.status = 'approved')
      )
  ) THEN
    UPDATE public.products SET status = 'draft', published_at = NULL WHERE id = p_product;
  END IF;

  RETURN a.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_product_publish_media()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $guard$
DECLARE
  v_check_publish boolean := false;
BEGIN
  IF NEW.status = 'published' THEN
    IF TG_OP = 'INSERT' THEN
      v_check_publish := true;
    ELSE
      v_check_publish := OLD.status IS DISTINCT FROM 'published';
    END IF;
    IF v_check_publish AND EXISTS (
      SELECT 1
      FROM public.media_assets m
      WHERE m.shop_id = NEW.shop_id
        AND m.bucket = 'media-staging'
        AND m.status IN ('pending','quarantined')
        AND m.deleted_at IS NULL
        AND (
          m.product_id = NEW.id
          OR EXISTS (
            SELECT 1 FROM public.product_images pi
            WHERE pi.product_id = NEW.id AND pi.storage_path = m.storage_path
          )
        )
    ) THEN
      RAISE EXCEPTION 'Photos en attente de moderation : le produit reste en brouillon jusqu a leur approbation.';
    END IF;
  END IF;
  RETURN NEW;
END;
$guard$;

DROP TRIGGER IF EXISTS products_guard_pending_media_publish ON public.products;
CREATE TRIGGER products_guard_pending_media_publish
BEFORE INSERT OR UPDATE OF status ON public.products
FOR EACH ROW EXECUTE FUNCTION public.guard_product_publish_media();

REVOKE ALL ON FUNCTION public.storage_claim(uuid,uuid,text,text,text,bigint,text,integer,integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.storage_claim(uuid,uuid,text,text,text,bigint,text,integer,integer,integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.storage_set_publish_bucket(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.storage_set_publish_bucket(uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.storage_attach_product(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.storage_attach_product(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.guard_product_publish_media() FROM PUBLIC, anon, authenticated;
