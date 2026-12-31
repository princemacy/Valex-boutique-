-- Corrections de l'audit du 31 décembre 2026 et règles du propriétaire.
-- Ce fichier n'est pas encore appliqué à la base en production.

-- 1) Le registre personnel du portefeuille est lisible par son titulaire
--    (la fonction filtre déjà sur auth.uid()).
revoke all on function public.my_ledger(integer) from public, anon;
grant execute on function public.my_ledger(integer) to authenticated;

-- 2) Contrôle des boutiques : accord automatique dès 0,70 et raison expliquée
--    au vendeur quand le dossier part à l'équipe.
do $patch$
declare d text; n text;
begin
  select pg_get_functiondef('public.shop_ai_review_decide(uuid,text,numeric,text,text,text,integer)'::regprocedure) into d;
  n := replace(d, 'IF v_confidence<0.90 THEN', 'IF v_confidence<0.70 THEN');
  if n = d then raise exception 'seuil d''approbation introuvable'; end if;
  d := n;
  n := replace(d,
    $a$'Votre dossier nécessite un contrôle complémentaire. Votre boutique reste privée pendant cet examen.'$a$,
    $b$'Votre dossier est transmis à l’équipe VAlex. Raison : '||COALESCE(NULLIF(v_reason,''),'le contrôle automatique n’a pas pu conclure')||' Votre boutique reste privée pendant cet examen.'$b$);
  if n = d then raise exception 'message de vérification introuvable'; end if;
  execute n;
end
$patch$;

-- 3) Le badge « Vendeur fondateur » est aussi donné quand l'IA valide la boutique.
do $patch$
declare d text; n text;
begin
  select pg_get_functiondef('public.guard_shop()'::regprocedure) into d;
  n := replace(d,
    $a$NEW.is_demo:=OLD.is_demo; NEW.is_verified:=OLD.is_verified;
    ELSIF NEW.status='approved'$a$,
    $b$NEW.is_demo:=OLD.is_demo; NEW.is_verified:=OLD.is_verified;
      IF NEW.status='approved' AND OLD.status IS DISTINCT FROM 'approved' AND NOT NEW.is_demo
         AND (SELECT count(*) FROM public.shops WHERE is_founder)<20 THEN
        NEW.is_founder:=true;
      END IF;
    ELSIF NEW.status='approved'$b$);
  if n = d then raise exception 'garde des boutiques inattendue'; end if;
  execute n;
end
$patch$;

-- 4) Paiement abandonné : message simple, sans numéro technique ni nom de prestataire.
do $patch$
declare d text; n text;
begin
  select pg_get_functiondef('public.checkout_group_expiry_review()'::regprocedure) into d;
  n := replace(d,
    $a$'La session de paiement '||g.id::text||' a expiré sans confirmation reçue par VAlex. Ne relancez pas le paiement ; le statut doit être rapproché avec Kobara.'$a$,
    $b$'Votre paiement n’a pas été confirmé. Si votre argent est parti, ne payez pas une deuxième fois : l’équipe VAlex vérifie. Sinon, vous pouvez recommencer.'$b$);
  if n = d then raise exception 'message de paiement introuvable'; end if;
  execute n;
end
$patch$;

-- 5) Gestion des accès ambassadeur : cette lecture existait dans le dépôt
--    mais n'avait jamais été installée.
CREATE OR REPLACE FUNCTION public.influencer_seller_access_management_list(p_shop_id uuid)
RETURNS TABLE(
  access_id uuid,
  influencer_id uuid,
  influencer_public_name text,
  influencer_bio text,
  social_accounts jsonb,
  access_level text,
  permissions text[],
  requested_permissions text[],
  granted_at timestamptz,
  commission_rate_bps integer,
  commission_ends_at timestamptz,
  access_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous à VAlex.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.shops
    WHERE id = p_shop_id AND owner_id = (SELECT auth.uid())
  ) THEN
    RAISE EXCEPTION 'Seul le propriétaire peut consulter les accès de cette boutique.';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.influencer_id,
    COALESCE(
      NULLIF(TRIM(app.public_name), ''),
      CASE
        WHEN NULLIF(TRIM(amb.tiktok_handle), '') IS NOT NULL
          THEN 'Ambassadeur @' || TRIM(amb.tiktok_handle)
        ELSE 'Partenaire VAlex'
      END
    )::text,
    app.bio,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'platform', sa.platform,
        'handle', sa.handle,
        'profile_url', sa.profile_url,
        'follower_count', sa.follower_count,
        'verification_status', sa.verification_status
      ) ORDER BY sa.platform)
      FROM public.influencer_social_accounts sa
      WHERE sa.user_id = a.influencer_id
    ), '[]'::jsonb)
    ||
    CASE
      WHEN amb.user_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.influencer_social_accounts sa
          WHERE sa.user_id = a.influencer_id AND sa.platform = 'tiktok'
        )
      THEN jsonb_build_array(jsonb_build_object(
        'platform', 'tiktok',
        'handle', amb.tiktok_handle,
        'profile_url', amb.profile_url,
        'follower_count', NULL,
        'verification_status', 'approved'
      ))
      ELSE '[]'::jsonb
    END,
    a.access_level,
    COALESCE(a.permissions, ARRAY[]::text[]),
    COALESCE(requested.requested_permissions, ARRAY[]::text[]),
    a.granted_at,
    attribution.commission_rate_bps,
    attribution.ends_at,
    a.status
  FROM public.influencer_shop_access a
  JOIN public.shops s
    ON s.id = a.shop_id
   AND s.owner_id = (SELECT auth.uid())
  LEFT JOIN public.influencer_applications app
    ON app.user_id = a.influencer_id
   AND app.status = 'verified'
  LEFT JOIN public.influencer_ambassador_applications amb
    ON amb.user_id = a.influencer_id
  LEFT JOIN public.influencer_shop_access_requests requested
    ON requested.id = a.access_request_id
  LEFT JOIN LATERAL (
    SELECT x.commission_rate_bps, x.ends_at
    FROM public.influencer_shop_attributions x
    WHERE x.shop_id = a.shop_id
      AND x.influencer_id = a.influencer_id
    ORDER BY x.starts_at DESC
    LIMIT 1
  ) attribution ON true
  WHERE a.shop_id = p_shop_id
  ORDER BY a.granted_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.influencer_seller_access_management_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.influencer_seller_access_management_list(uuid) TO authenticated;

-- 6) Demande du propriétaire : retrait des deux boutiques de test et des deux
--    vidéos portant le filigrane TikTok d'un autre compte. Rien n'est supprimé.
alter table public.shops disable trigger guard_shop;
update public.shops set is_active = false, paused_until = null
 where id in ('b0774597-e7fa-477b-adf0-1e73200aedad', '931a6248-6365-404c-96c5-53e30e7f4dd0');
update public.shops set is_founder = true
 where id = 'b97f287e-7b45-43ee-b0ca-d9c57d26f127' and status = 'approved';
alter table public.shops enable trigger guard_shop;

alter table public.video_posts disable trigger video_posts_guard_moderation;
update public.video_posts
   set moderation_status = 'quarantined', moderated_at = now(),
       moderation_note = 'La vidéo porte le filigrane d’une autre plateforme. Envoyez votre vidéo originale, sans filigrane.',
       moderation_categories = '["filigrane_autre_plateforme"]'::jsonb
 where id in ('957ed22c-ec4a-4acc-ae37-1572905ff496', '181b948d-aaae-42eb-926f-fc149d15d2be')
   and moderation_status = 'published';
alter table public.video_posts enable trigger video_posts_guard_moderation;
