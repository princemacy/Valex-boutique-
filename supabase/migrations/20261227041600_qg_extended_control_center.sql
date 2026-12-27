CREATE OR REPLACE FUNCTION public.admin_qg_extended_ops(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, auth, pg_temp
AS $function$
DECLARE
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 200);
  result jsonb;
BEGIN
  IF public.is_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Accès réservé au QG avec double vérification.'
      USING errcode = '42501';
  END IF;

  SELECT jsonb_build_object(
    'generated_at', now(),
    'limit', lim,

    'partners', jsonb_build_object(
      'requests', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT r.id, r.shop_id, r.seller_id, r.requester_id, r.status,
                 r.expires_at, r.created_at, r.updated_at,
                 r.requested_commission_rate_bps, r.counter_commission_rate_bps,
                 r.counter_note, r.countered_at, r.responded_at,
                 r.final_commission_rate_bps, r.agreement_id,
                 r.requester_terms_version, r.requester_terms_accepted_at,
                 s.name AS shop_name,
                 sp.username AS seller_username, sp.first_name AS seller_first_name,
                 sp.last_name AS seller_last_name,
                 rp.username AS requester_username, rp.first_name AS requester_first_name,
                 rp.last_name AS requester_last_name
          FROM private.seller_partner_requests r
          LEFT JOIN public.shops s ON s.id = r.shop_id
          LEFT JOIN public.profiles sp ON sp.id = r.seller_id
          LEFT JOIN public.profiles rp ON rp.id = r.requester_id
          ORDER BY r.created_at DESC LIMIT lim
        ) x
      ),
      'renewals', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT rr.id, rr.agreement_id, rr.shop_id, rr.seller_id, rr.partner_id,
                 rr.requested_by, rr.status, rr.expires_at, rr.decided_at,
                 rr.created_at, rr.updated_at, s.name AS shop_name,
                 sp.username AS seller_username, pp.username AS partner_username
          FROM public.seller_partner_renewal_requests rr
          LEFT JOIN public.shops s ON s.id = rr.shop_id
          LEFT JOIN public.profiles sp ON sp.id = rr.seller_id
          LEFT JOIN public.profiles pp ON pp.id = rr.partner_id
          ORDER BY rr.created_at DESC LIMIT lim
        ) x
      ),
      'suspensions', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.suspended_at DESC), '[]'::jsonb)
        FROM (
          SELECT ss.id, ss.agreement_id, ss.suspended_by, ss.suspended_at,
                 ss.reason, ss.resumed_by, ss.resumed_at,
                 ag.shop_id, sh.name AS shop_name,
                 p.username AS suspended_by_username
          FROM public.seller_partner_suspensions ss
          LEFT JOIN public.seller_partner_agreements ag ON ag.id = ss.agreement_id
          LEFT JOIN public.shops sh ON sh.id = ag.shop_id
          LEFT JOIN public.profiles p ON p.id = ss.suspended_by
          ORDER BY ss.suspended_at DESC LIMIT lim
        ) x
      ),
      'negotiations', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT e.id, e.request_id, e.actor_id, e.event_type,
                 e.commission_rate_bps, left(e.message, 500) AS message,
                 e.created_at, p.username AS actor_username
          FROM private.seller_partner_negotiation_events e
          LEFT JOIN public.profiles p ON p.id = e.actor_id
          ORDER BY e.created_at DESC LIMIT lim
        ) x
      )
    ),

    'sponsored', jsonb_build_object(
      'settings', (SELECT to_jsonb(s) FROM public.sponsored_settings s ORDER BY s.singleton DESC LIMIT 1),
      'presets', (
        SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.sort_order), '[]'::jsonb)
        FROM public.sponsored_presets p
      ),
      'campaigns', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT c.id, c.shop_id, c.product_id, c.owner_id, c.status, c.stop_reason,
                 c.starts_at, c.ends_at, c.budget_cents, c.spent_cents,
                 c.settled_cents, c.refunded_cents, c.daily_budget_cents,
                 c.spent_today_cents, c.spent_day, c.max_cpc_cents,
                 c.target_departments, c.impressions, c.views, c.clicks,
                 c.billable_clicks, c.qualified_clicks, c.visible_ms_total,
                 c.dwell_ms_total, c.created_at, c.updated_at,
                 sh.name AS shop_name, pr.title AS product_title
          FROM public.sponsored_campaigns c
          LEFT JOIN public.shops sh ON sh.id = c.shop_id
          LEFT JOIN public.products pr ON pr.id = c.product_id
          ORDER BY c.created_at DESC LIMIT lim
        ) x
      ),
      'impression_audit', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.served_at DESC), '[]'::jsonb)
        FROM (
          SELECT i.id, i.campaign_id, i.product_id, i.surface, i.position,
                 i.price_cents, i.served_at, i.viewed_at, i.visible_ms,
                 i.clicked_at, i.click_billable, i.click_note,
                 i.billed_cents, i.settled_at, i.voided, i.dwell_ms
          FROM public.sponsored_impressions i
          ORDER BY i.served_at DESC LIMIT lim
        ) x
      )
    ),

    'feed', jsonb_build_object(
      'config', (SELECT to_jsonb(c) FROM public.feed_config c WHERE c.singleton LIMIT 1),
      'stages', (
        SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.stage_no), '[]'::jsonb)
        FROM public.feed_stage_config s
      ),
      'boost_settings', (SELECT to_jsonb(b) FROM public.feed_boost_settings b WHERE b.singleton LIMIT 1),
      'boost_tiers', (
        SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.sort_order), '[]'::jsonb)
        FROM public.feed_boost_tiers t
      ),
      'boosts', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT b.id, b.content_type, b.content_id, b.owner_id, b.points,
                 b.multiplier, b.starts_at, b.ends_at, b.status, b.stop_reason,
                 b.stopped_at, b.unused_fraction, b.price_cents, b.refund_cents,
                 b.refund_status, b.tier_code, b.audience_cap, b.created_at
          FROM public.feed_boosts b
          ORDER BY b.created_at DESC LIMIT lim
        ) x
      ),
      'content_summary', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.status, x.stage), '[]'::jsonb)
        FROM (
          SELECT f.status, f.stage, count(*) AS items,
                 coalesce(sum(f.total_impressions), 0) AS impressions,
                 round(coalesce(avg(f.last_score), 0)::numeric, 3) AS avg_score,
                 max(f.updated_at) AS last_updated
          FROM public.feed_content f
          GROUP BY f.status, f.stage
        ) x
      )
    ),

    'community', jsonb_build_object(
      'chat_reports', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT r.id, r.reporter_id, r.reported_user_id, r.message_id,
                 r.thread_id, r.reason, r.details, r.status, r.created_at,
                 rp.username AS reporter_username,
                 tp.username AS reported_username,
                 t.kind AS thread_kind, t.title AS thread_title
          FROM public.chat_reports r
          LEFT JOIN public.profiles rp ON rp.id = r.reporter_id
          LEFT JOIN public.profiles tp ON tp.id = r.reported_user_id
          LEFT JOIN public.chat_threads t ON t.id = r.thread_id
          ORDER BY r.created_at DESC LIMIT lim
        ) x
      ),
      'videos', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT v.id, v.user_id, v.shop_id, v.title, v.category,
                 left(coalesce(v.caption, ''), 400) AS caption,
                 v.storage_path, v.created_at, v.moderation_status,
                 v.moderated_at, v.moderation_note, v.moderation_provider,
                 v.moderation_model, v.moderation_confidence,
                 v.moderation_categories, v.orientation, v.aspect_ratio,
                 v.product_id, v.publication_type, v.requested_product_id,
                 v.product_selection_required, v.views,
                 p.username AS creator_username, s.name AS shop_name
          FROM public.video_posts v
          LEFT JOIN public.profiles p ON p.id = v.user_id
          LEFT JOIN public.shops s ON s.id = v.shop_id
          ORDER BY v.created_at DESC LIMIT lim
        ) x
      ),
      'video_summary', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.moderation_status), '[]'::jsonb)
        FROM (
          SELECT moderation_status, count(*) AS items, coalesce(sum(views),0) AS views
          FROM public.video_posts GROUP BY moderation_status
        ) x
      )
    ),

    'payments', jsonb_build_object(
      'intents', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT i.id, i.order_id, i.provider, i.amount_cents, i.currency,
                 i.status, i.created_at, i.updated_at,
                 o.number AS order_number
          FROM public.payment_intents i
          LEFT JOIN public.orders o ON o.id = i.order_id
          ORDER BY i.created_at DESC LIMIT lim
        ) x
      ),
      'events', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.received_at DESC), '[]'::jsonb)
        FROM (
          SELECT e.id, e.provider, e.event_type, e.signature_valid,
                 e.status, e.attempts, e.received_at, e.processed_at,
                 left(coalesce(e.error, ''), 500) AS error
          FROM public.payment_events e
          ORDER BY e.received_at DESC LIMIT lim
        ) x
      ),
      'refunds', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT r.id, r.payment_intent_id, r.order_id, r.amount_cents,
                 r.fee_cents, r.net_cents, r.status, r.reason,
                 r.created_at, r.decided_at, r.completed_at,
                 o.number AS order_number
          FROM public.refunds r
          LEFT JOIN public.orders o ON o.id = r.order_id
          ORDER BY r.created_at DESC LIMIT lim
        ) x
      ),
      'event_summary', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.provider, x.status), '[]'::jsonb)
        FROM (
          SELECT provider, status, count(*) AS events,
                 count(*) FILTER (WHERE signature_valid IS FALSE) AS invalid_signatures,
                 max(received_at) AS last_received
          FROM public.payment_events GROUP BY provider, status
        ) x
      )
    ),

    'notifications', jsonb_build_object(
      'outbox', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT o.id, o.channel, o.status, o.attempts,
                 left(coalesce(o.last_error, ''), 300) AS last_error,
                 o.created_at, o.sent_at, o.next_attempt_at,
                 o.provider_message_id
          FROM public.notification_outbox o
          ORDER BY o.created_at DESC LIMIT lim
        ) x
      ),
      'delivery_summary', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.status), '[]'::jsonb)
        FROM (
          SELECT d.status, count(*) AS deliveries,
                 coalesce(sum(d.attempts),0) AS attempts,
                 max(d.created_at) AS last_created
          FROM public.notification_deliveries d
          GROUP BY d.status
        ) x
      )
    ),

    'integrations', jsonb_build_object(
      'product_api_keys', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT k.id, k.owner_id, k.label, k.key_prefix, k.scopes,
                 k.rate_limit_per_minute, k.created_at, k.expires_at,
                 k.revoked_at, k.last_used_at, k.auth_type,
                 k.oauth_client_name,
                 p.username AS owner_username
          FROM private.product_api_keys k
          LEFT JOIN public.profiles p ON p.id = k.owner_id
          ORDER BY k.created_at DESC LIMIT lim
        ) x
      ),
      'product_api_usage', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT u.id, u.api_key_id, u.product_code, u.endpoint,
                 u.http_status, u.created_at,
                 p.username AS owner_username
          FROM private.product_api_usage u
          LEFT JOIN public.profiles p ON p.id = u.owner_id
          ORDER BY u.created_at DESC LIMIT lim
        ) x
      ),
      'image_concepts', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.votes_count DESC, x.updated_at DESC), '[]'::jsonb)
        FROM (
          SELECT c.id, c.concept_key, c.product_type, c.brand, c.model,
                 c.canonical_term, c.aliases, c.status, c.visual_confidence,
                 c.votes_count, c.shops_count, c.updated_at
          FROM public.product_image_concepts c
          ORDER BY c.votes_count DESC, c.updated_at DESC LIMIT lim
        ) x
      ),
      'image_provider_usage', (
        SELECT coalesce(jsonb_agg(to_jsonb(u) ORDER BY u.provider), '[]'::jsonb)
        FROM public.product_image_provider_usage u
      )
    ),

    'media', jsonb_build_object(
      'assets_summary', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.kind, x.status), '[]'::jsonb)
        FROM (
          SELECT kind, status, count(*) AS assets,
                 coalesce(sum(bytes),0) AS bytes,
                 max(created_at) AS last_created
          FROM public.media_assets
          WHERE deleted_at IS NULL
          GROUP BY kind, status
        ) x
      ),
      'assets_recent', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT a.id, a.shop_id, a.product_id, a.bucket, a.storage_path,
                 a.mime, a.bytes, a.kind, a.status, a.width, a.height,
                 a.duration_seconds, a.review_note, a.created_at,
                 a.reviewed_at, a.moderation_provider, a.moderation_model,
                 a.moderation_confidence, a.moderation_decision,
                 s.name AS shop_name
          FROM public.media_assets a
          LEFT JOIN public.shops s ON s.id = a.shop_id
          WHERE a.deleted_at IS NULL
          ORDER BY a.created_at DESC LIMIT lim
        ) x
      ),
      'orphans', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.quarantined_at DESC), '[]'::jsonb)
        FROM (
          SELECT q.id, q.source_bucket, q.storage_path, q.mime,
                 q.bytes, q.original_created_at, q.quarantined_at
          FROM public.media_orphan_quarantine q
          ORDER BY q.quarantined_at DESC LIMIT lim
        ) x
      ),
      'shop_ai_reviews', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.updated_at DESC), '[]'::jsonb)
        FROM (
          SELECT j.shop_id, j.state, j.attempts, j.deadline_at,
                 j.next_attempt_at, j.decision, j.confidence,
                 j.provider, j.model, left(coalesce(j.reason, ''), 400) AS reason,
                 left(coalesce(j.last_error, ''), 400) AS last_error,
                 j.created_at, j.updated_at, j.decided_at,
                 s.name AS shop_name
          FROM private.shop_ai_review_jobs j
          LEFT JOIN public.shops s ON s.id = j.shop_id
          ORDER BY j.updated_at DESC LIMIT lim
        ) x
      )
    ),

    'logistics', jsonb_build_object(
      'routes', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.researched_at DESC NULLS LAST), '[]'::jsonb)
        FROM (
          SELECT rp.from_dept, rp.to_dept, rp.researched_cents,
                 rp.price_cents, rp.proposed_cents, rp.status,
                 rp.sources, rp.note, rp.researched_at, rp.approved_at
          FROM public.route_prices rp
          ORDER BY rp.researched_at DESC NULLS LAST LIMIT lim
        ) x
      ),
      'relays', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
        FROM (
          SELECT r.id, r.name, r.department, r.city, r.landmark,
                 r.phone, r.hours, r.manager_id, r.fee_mode, r.fee_value,
                 r.is_active, r.created_at
          FROM public.relays r
          ORDER BY r.created_at DESC LIMIT lim
        ) x
      )
    ),

    'credits', jsonb_build_object(
      'packs', (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.side, p.kind, p.code), '[]'::jsonb) FROM public.credit_packs p),
      'costs', (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.side, c.kind, c.code), '[]'::jsonb) FROM public.credit_costs c),
      'holds', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.status), '[]'::jsonb)
        FROM (
          SELECT h.status, count(*) AS holds, coalesce(sum(h.amount),0) AS units
          FROM public.credit_holds h GROUP BY h.status
        ) x
      ),
      'movements', (
        SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.kind), '[]'::jsonb)
        FROM (
          SELECT m.kind, count(*) AS entries, coalesce(sum(m.delta),0) AS net_units
          FROM public.credit_movements m GROUP BY m.kind
        ) x
      )
    )
  ) INTO result;

  RETURN result;
END
$function$;

REVOKE ALL ON FUNCTION public.admin_qg_extended_ops(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_qg_extended_ops(integer) TO authenticated;
