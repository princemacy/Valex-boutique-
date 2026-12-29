-- VAlex advertising artwork guard.
-- New paid campaigns must reference an owned, quota-backed JPEG image asset.
-- Staff approval additionally requires a server-decoded 1200x675 image.
BEGIN;

CREATE OR REPLACE FUNCTION public.guard_ad_campaign_image_asset()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_owner uuid;
  v_storage_path text;
BEGIN
  -- A campaign image may be cleared by the moderation rejection/cleanup path.
  IF NEW.image_path IS NULL OR btrim(NEW.image_path) = '' THEN
    IF TG_OP = 'UPDATE' THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Image de publicité requise.';
  END IF;

  IF NEW.image_path !~ '^product-images/.+' THEN
    RAISE EXCEPTION 'Image publicitaire invalide : téléversez une image depuis le formulaire VAlex.'
      USING ERRCODE = '23514';
  END IF;

  v_storage_path := substr(NEW.image_path, length('product-images/') + 1);

  SELECT s.owner_id
  INTO v_owner
  FROM public.shops s
  WHERE s.id = NEW.shop_id;

  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Boutique introuvable pour cette publicité.'
      USING ERRCODE = '23503';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.media_assets m
    WHERE m.shop_id = NEW.shop_id
      AND m.uploaded_by = v_owner
      AND m.storage_path = v_storage_path
      AND split_part(m.storage_path, '/', 1) = v_owner::text
      AND m.kind = 'image'
      AND m.mime = 'image/jpeg'
      AND m.deleted_at IS NULL
      AND (
        (
          m.bucket = 'media-staging'
          AND m.publish_bucket = 'product-images'
          AND m.status IN ('pending', 'quarantined')
        )
        OR
        (
          m.bucket = 'product-images'
          AND m.publish_bucket = 'product-images'
          AND m.status = 'approved'
        )
      )
  ) THEN
    RAISE EXCEPTION 'Image publicitaire invalide : le fichier doit être téléversé et suivi par VAlex.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_ad_campaign_image_asset()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS ad_campaign_image_asset_guard ON public.ad_campaigns;
CREATE TRIGGER ad_campaign_image_asset_guard
BEFORE INSERT OR UPDATE OF image_path, shop_id
ON public.ad_campaigns
FOR EACH ROW
EXECUTE FUNCTION public.guard_ad_campaign_image_asset();

-- Keep the existing staff/MFA gate and paid-wallet refund behavior, but make
-- the database independently refuse ad approval unless the media moderation
-- endpoint has decoded the exact required 1200x675 image.
CREATE OR REPLACE FUNCTION public.ad_moderate(
  p_campaign uuid,
  p_status text,
  p_note text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  me uuid;
  c record;
  v_storage_path text;
BEGIN
  me := public.require_role(array['admin', 'owner', 'moderator'], true);

  SELECT *
  INTO c
  FROM public.ad_campaigns
  WHERE id = p_campaign
  FOR UPDATE;

  IF p_status = 'approved' THEN
    IF c.id IS NULL THEN
      RAISE EXCEPTION 'Publicité introuvable.';
    END IF;

    IF c.image_path IS NULL OR c.image_path !~ '^product-images/.+' THEN
      RAISE EXCEPTION 'Image publicitaire invalide : aucun média VAlex approuvé.'
        USING ERRCODE = '23514';
    END IF;

    v_storage_path := substr(c.image_path, length('product-images/') + 1);

    IF NOT EXISTS (
      SELECT 1
      FROM public.media_assets m
      WHERE m.shop_id = c.shop_id
        AND m.storage_path = v_storage_path
        AND m.bucket = 'product-images'
        AND m.publish_bucket = 'product-images'
        AND m.kind = 'image'
        AND m.mime = 'image/jpeg'
        AND m.status = 'approved'
        AND m.moderation_decision = 'approved'
        AND m.width = 1200
        AND m.height = 675
        AND abs(m.aspect_ratio - (16::numeric / 9::numeric)) < 0.0001
        AND m.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Image publicitaire non conforme : le serveur exige un JPG 1200 × 675 (16:9) approuvé.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_status = 'rejected'
     AND c.id IS NOT NULL
     AND c.paid_from_wallet
     AND c.status IN ('queued', 'pending_payment') THEN
    PERFORM private.wallet_tx(
      public.ad_shop_owner(c.shop_id),
      'ad-refund:' || c.id::text,
      'refund',
      c.price_cents,
      'ad_refund',
      c.id::text,
      'Publicité refusée : remboursement'
    );

    UPDATE public.ad_campaigns
    SET status = 'rejected',
        moderation_status = 'rejected',
        moderation_note = nullif(trim(p_note), ''),
        updated_at = now()
    WHERE id = c.id;

    INSERT INTO public.ad_events(campaign_id, event_type, actor_id, detail)
    VALUES (
      c.id,
      'moderated',
      me,
      jsonb_build_object('status', p_status, 'note', nullif(trim(p_note), ''))
    );

    PERFORM public.ad_tick();
    RETURN 'rejected';
  END IF;

  RETURN private.ad_moderate_legacy(p_campaign, p_status, p_note);
END;
$function$;

-- The historical implementation must only be reachable through this
-- guarded public wrapper. Its owner (postgres) retains implicit execution
-- rights, so the SECURITY DEFINER wrapper can still delegate safely.
REVOKE ALL ON FUNCTION private.ad_moderate_legacy(uuid, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.ad_moderate(uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ad_moderate(uuid, text, text)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.guard_ad_campaign_image_asset() IS
  'Refuse toute nouvelle campagne payante dont le visuel ne correspond pas à un média JPEG appartenant à la boutique et géré par le pipeline VAlex.';
COMMENT ON FUNCTION public.ad_moderate(uuid, text, text) IS
  'Décision de modération publicitaire protégée staff/AAL2; l’approbation exige un média réellement décodé en 1200x675 par le serveur.';

NOTIFY pgrst, 'reload schema';
COMMIT;
