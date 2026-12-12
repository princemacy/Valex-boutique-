BEGIN;
UPDATE storage.buckets SET public=false WHERE id='product-videos';
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('video-staging','video-staging',false,31457280,ARRAY['video/mp4','video/webm','video/quicktime']::text[])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('product-videos-public','product-videos-public',true,31457280,ARRAY['video/mp4','video/webm','video/quicktime']::text[])
ON CONFLICT(id) DO UPDATE SET public=true,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS video_staging_owner_insert ON storage.objects;
CREATE POLICY video_staging_owner_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
 bucket_id='video-staging'
 AND (storage.foldername(name))[1]=(SELECT auth.uid())::text
 AND public.storage_path_allowed('video-staging',name)
 AND EXISTS(
  SELECT 1 FROM public.media_assets m
  WHERE m.bucket='video-staging' AND m.storage_path=name
   AND m.uploaded_by=(SELECT auth.uid()) AND m.kind='video'
   AND m.status='pending' AND m.deleted_at IS NULL
   AND (public.owns_shop(m.shop_id) OR public.is_owner() OR public.is_moderator())
 )
);
DROP POLICY IF EXISTS video_staging_owner_read ON storage.objects;
CREATE POLICY video_staging_owner_read ON storage.objects
FOR SELECT TO authenticated
USING (
 bucket_id='video-staging' AND (
  (storage.foldername(name))[1]=(SELECT auth.uid())::text
  OR public.is_owner() OR public.is_moderator()
  OR EXISTS(
   SELECT 1 FROM public.media_assets m
   WHERE m.bucket='video-staging' AND m.storage_path=name
    AND (public.owns_shop(m.shop_id) OR private.influencer_shop_has_permission(m.shop_id,'media.manage'))
  )
 )
);
DROP POLICY IF EXISTS video_staging_owner_delete ON storage.objects;
CREATE POLICY video_staging_owner_delete ON storage.objects
FOR DELETE TO authenticated
USING (
 bucket_id='video-staging' AND (
  (storage.foldername(name))[1]=(SELECT auth.uid())::text
  OR public.is_owner() OR public.is_moderator()
 )
);

CREATE OR REPLACE FUNCTION public.storage_mime_kind(p_bucket text,p_mime text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE v_mime text:=lower(coalesce(p_mime,''));
BEGIN
 IF p_bucket IN ('product-images','shop-logos','media-staging','relay-photos') THEN
  IF v_mime IN ('image/jpeg','image/png','image/webp','image/avif') THEN RETURN 'image'; END IF;
 ELSIF p_bucket IN ('product-videos','video-staging','product-videos-public') THEN
  IF v_mime IN ('video/mp4','video/webm','video/quicktime') THEN RETURN 'video'; END IF;
 ELSIF p_bucket IN ('id-docs','courier-docs') THEN
  IF v_mime IN ('image/jpeg','image/png','image/webp','application/pdf') THEN RETURN 'doc'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.storage_path_allowed(p_bucket text, p_path text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO pg_catalog
AS $function$
  SELECT CASE
    WHEN p_path IS NULL OR length(btrim(p_path)) < 3 THEN false
    WHEN p_path ~ '^/' THEN false
    WHEN p_path ~ '(^|/)\.\.(/|$)' THEN false
    WHEN position(chr(92) IN p_path) > 0 THEN false
    WHEN p_path ~* '\.(exe|sh|bat|cmd|js|mjs|html?|php|py|rb|svg)(\?|$)' THEN false
    WHEN p_bucket IN ('product-images','shop-logos','media-staging','relay-photos')
      THEN p_path ~* '\.(jpe?g|png|webp|avif)$'
    WHEN p_bucket IN ('product-videos','video-staging','product-videos-public')
      THEN p_path ~* '\.(mp4|webm|mov)$'
    WHEN p_bucket IN ('id-docs','courier-docs')
      THEN p_path ~* '\.(jpe?g|png|webp|pdf)$'
    ELSE false
  END;
$function$;

CREATE OR REPLACE FUNCTION public.storage_claim(
 p_shop uuid,p_product uuid,p_bucket text,p_path text,p_mime text,p_bytes bigint,
 p_sha256 text DEFAULT NULL,p_width integer DEFAULT NULL,p_height integer DEFAULT NULL,p_duration_seconds integer DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,private,pg_temp AS $$
DECLARE me uuid:=auth.uid(); pol record; v_kind text; v_usage record; v_total bigint;
 v_media_count int; v_id uuid; v_today date:=current_date; v_owner boolean:=false; v_delegate boolean:=false;
BEGIN
 IF me IS NULL THEN SELECT owner_id INTO me FROM public.shops WHERE id=p_shop; IF me IS NULL THEN RAISE EXCEPTION 'Boutique introuvable.'; END IF; v_owner:=true;
 ELSE
  v_owner:=public.owns_shop(p_shop);
  IF NOT v_owner THEN
   v_delegate:=private.influencer_shop_has_permission(p_shop,'media.manage');
   IF NOT v_delegate OR p_bucket NOT IN ('product-images','media-staging') OR (p_product IS NULL AND p_bucket<>'media-staging') THEN RAISE EXCEPTION 'Acces refuse.'; END IF;
  END IF;
 END IF;
 IF p_bucket NOT IN ('product-images','product-videos','shop-logos','media-staging','video-staging','relay-photos','id-docs','courier-docs') THEN RAISE EXCEPTION 'Bucket inconnu.'; END IF;
 IF NOT public.storage_path_allowed(p_bucket,p_path) THEN RAISE EXCEPTION 'Chemin ou extension interdite.'; END IF;
 IF v_delegate AND split_part(trim(p_path), '/', 1)<>me::text THEN RAISE EXCEPTION 'Un influenceur doit televerser dans son propre dossier.'; END IF;
 v_kind:=public.storage_mime_kind(p_bucket,p_mime); IF v_kind IS NULL THEN RAISE EXCEPTION 'Type de fichier refuse.'; END IF;
 IF p_bytes IS NULL OR p_bytes<=0 THEN RAISE EXCEPTION 'Taille de fichier invalide.'; END IF;
 SELECT * INTO pol FROM public.storage_quota_policies WHERE id='default' AND active;
 IF pol.id IS NULL THEN RAISE EXCEPTION 'Quotas de stockage indisponibles.'; END IF;
 IF v_kind='image' AND p_bytes>pol.max_image_bytes THEN RAISE EXCEPTION 'Image trop volumineuse (maximum % octets).',pol.max_image_bytes;
 ELSIF v_kind='video' AND p_bytes>pol.max_video_bytes THEN RAISE EXCEPTION 'Video trop volumineuse (maximum % octets).',pol.max_video_bytes;
 ELSIF v_kind='doc' AND p_bytes>pol.max_doc_bytes THEN RAISE EXCEPTION 'Document trop volumineux (maximum % octets).',pol.max_doc_bytes; END IF;
 IF v_kind='video' THEN
  IF p_duration_seconds IS NULL OR p_duration_seconds<=0 THEN RAISE EXCEPTION 'Duree video requise.'; END IF;
  IF p_duration_seconds>pol.max_video_seconds THEN RAISE EXCEPTION 'Video trop longue (maximum % secondes).',pol.max_video_seconds; END IF;
 END IF;
 IF p_product IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM public.products WHERE id=p_product AND shop_id=p_shop) THEN RAISE EXCEPTION 'Produit hors de cette boutique.'; END IF;
 ELSIF v_delegate THEN RAISE EXCEPTION 'Un influenceur ne peut televerser que des images rattachees a un produit.';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('storage:'||p_shop::text));
 IF p_product IS NOT NULL THEN
  SELECT count(*) INTO v_media_count FROM public.media_assets WHERE product_id=p_product AND status NOT IN ('rejected','deleted');
  IF v_media_count>=pol.max_media_per_product THEN RAISE EXCEPTION 'Nombre maximal de medias atteint pour ce produit.'; END IF;
 END IF;
 INSERT INTO public.storage_usage(shop_id,media_date) VALUES(p_shop,v_today) ON CONFLICT(shop_id,media_date) DO NOTHING;
 SELECT * INTO v_usage FROM public.storage_usage WHERE shop_id=p_shop AND media_date=v_today FOR UPDATE;
 IF v_kind='image' AND v_usage.images_count>=pol.max_images_per_day THEN RAISE EXCEPTION 'Quota quotidien d images atteint.'; END IF;
 IF v_kind='video' AND v_usage.videos_count>=pol.max_videos_per_day THEN RAISE EXCEPTION 'Quota quotidien de videos atteint.'; END IF;
 SELECT coalesce(sum(bytes_used),0) INTO v_total FROM public.storage_usage WHERE shop_id=p_shop;
 IF v_total+p_bytes>pol.max_shop_bytes THEN RAISE EXCEPTION 'Volume maximal de la boutique atteint.'; END IF;
 INSERT INTO public.media_assets(shop_id,product_id,uploaded_by,bucket,storage_path,mime,bytes,kind,sha256,width,height,duration_seconds)
 VALUES(p_shop,p_product,me,p_bucket,trim(p_path),lower(p_mime),p_bytes,v_kind,nullif(trim(p_sha256),''),p_width,p_height,p_duration_seconds) RETURNING id INTO v_id;
 UPDATE public.storage_usage SET images_count=images_count+CASE WHEN v_kind='image' THEN 1 ELSE 0 END,
  videos_count=videos_count+CASE WHEN v_kind='video' THEN 1 ELSE 0 END,bytes_used=bytes_used+p_bytes,updated_at=now()
 WHERE shop_id=p_shop AND media_date=v_today;
 RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION public.storage_set_publish_bucket(p_asset uuid,p_bucket text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,private,pg_temp AS $function$
DECLARE a record; v_owner boolean:=false; v_delegate boolean:=false;
BEGIN
 IF p_bucket NOT IN ('product-images','shop-logos','product-videos-public') THEN RAISE EXCEPTION 'Bucket de publication invalide.'; END IF;
 SELECT * INTO a FROM public.media_assets WHERE id=p_asset FOR UPDATE;
 IF a.id IS NULL THEN RAISE EXCEPTION 'Media introuvable.'; END IF;
 v_owner:=public.owns_shop(a.shop_id) OR public.is_owner() OR public.is_moderator();
 v_delegate:=a.uploaded_by=auth.uid() AND private.influencer_shop_has_permission(a.shop_id,'media.manage');
 IF NOT v_owner AND NOT v_delegate THEN RAISE EXCEPTION 'Acces refuse.'; END IF;
 IF a.bucket NOT IN ('media-staging','video-staging') OR a.status NOT IN ('pending','quarantined') OR a.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Media non staged.'; END IF;
 IF p_bucket='product-videos-public' THEN
  IF a.kind<>'video' OR a.bucket<>'video-staging' OR a.product_id IS NULL OR v_delegate THEN RAISE EXCEPTION 'Seul le vendeur peut publier une video de produit.'; END IF;
 ELSE
  IF a.kind<>'image' OR a.bucket<>'media-staging' THEN RAISE EXCEPTION 'Type de media incompatible.'; END IF;
 END IF;
 IF v_delegate AND (p_bucket<>'product-images' OR a.product_id IS NULL) THEN RAISE EXCEPTION 'Un influenceur ne peut publier que des images produit.'; END IF;
 UPDATE public.media_assets SET publish_bucket=p_bucket WHERE id=p_asset;
END $function$;
UPDATE public.shop_delivery SET mode=CASE WHEN mode='zones' THEN 'separate' ELSE mode END,dept_fees='{}'::jsonb,fees_may_vary=false,zones=NULL,updated_at=now()
WHERE dept_fees<>'{}'::jsonb OR fees_may_vary OR mode='zones' OR zones IS NOT NULL;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.shop_delivery'::regclass AND conname='shop_delivery_no_department_grid') THEN
  ALTER TABLE public.shop_delivery ADD CONSTRAINT shop_delivery_no_department_grid CHECK(dept_fees='{}'::jsonb);
 END IF;
END $$;
COMMIT;