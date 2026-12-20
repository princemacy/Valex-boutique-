-- VAlex: reliable public view counters, catalog search filters, and Excel chat files.
-- Additive only: keep the existing product count_view(uuid) RPC for older clients.

ALTER TABLE public.video_posts
  ADD COLUMN IF NOT EXISTS views bigint NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS video_posts_published_views_idx
  ON public.video_posts (views DESC, created_at DESC)
  WHERE moderation_status = 'published';

-- A visitor is counted once per content item per calendar day. Only a hashed
-- user/visitor key is stored; the raw browser-generated UUID is never persisted.
CREATE TABLE IF NOT EXISTS private.content_view_dedup (
  content_type text NOT NULL CHECK (content_type IN ('product', 'video')),
  content_id uuid NOT NULL,
  view_day date NOT NULL DEFAULT current_date,
  viewer_hash text NOT NULL CHECK (length(viewer_hash) = 32),
  counted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT content_view_dedup_pkey
    PRIMARY KEY (content_type, content_id, view_day, viewer_hash)
);

CREATE INDEX IF NOT EXISTS content_view_dedup_day_idx
  ON private.content_view_dedup (view_day);

REVOKE ALL ON TABLE private.content_view_dedup FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.count_content_view(
  p_type text,
  p_id uuid,
  p_visitor text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  v_viewer_hash text;
  v_inserted integer;
BEGIN
  IF p_id IS NULL OR p_type IS NULL OR p_type NOT IN ('product', 'video') THEN
    RETURN false;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_viewer_hash := md5('user:' || auth.uid()::text);
  ELSIF p_visitor ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_viewer_hash := md5('visitor:' || lower(p_visitor));
  ELSE
    RETURN false;
  END IF;

  -- Keep the same per-item/IP throttling discipline as the existing product
  -- counter. This prevents anonymous clients from rotating visitor UUIDs to
  -- inflate public view totals.
  BEGIN
    PERFORM private.take_limit(
      'content_view:' || p_type || ':' || p_id::text,
      5,
      interval '10 minutes'
    );
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM LIKE 'Trop de demandes.%' THEN
        RETURN false;
      END IF;
      RAISE;
  END;

  IF p_type = 'product' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.catalog_products cp
      WHERE cp.id = p_id
    ) THEN
      RETURN false;
    END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM public.video_posts v
      WHERE v.id = p_id AND v.moderation_status = 'published'
    ) THEN
      RETURN false;
    END IF;
  END IF;

  INSERT INTO private.content_view_dedup (
    content_type, content_id, view_day, viewer_hash
  )
  VALUES (p_type, p_id, current_date, v_viewer_hash)
  ON CONFLICT DO NOTHING
  RETURNING 1 INTO v_inserted;

  IF v_inserted IS NULL THEN
    RETURN false;
  END IF;

  IF p_type = 'product' THEN
    UPDATE public.products
       SET views = COALESCE(views, 0) + 1
     WHERE id = p_id AND status = 'published';

    IF NOT FOUND THEN
      DELETE FROM private.content_view_dedup
       WHERE content_type = p_type AND content_id = p_id
         AND view_day = current_date AND viewer_hash = v_viewer_hash;
      RETURN false;
    END IF;

    INSERT INTO public.product_view_days (product_id, day, n)
    VALUES (p_id, current_date, 1)
    ON CONFLICT (product_id, day)
    DO UPDATE SET n = public.product_view_days.n + 1;
  ELSE
    UPDATE public.video_posts
       SET views = COALESCE(views, 0) + 1
     WHERE id = p_id AND moderation_status = 'published';

    IF NOT FOUND THEN
      DELETE FROM private.content_view_dedup
       WHERE content_type = p_type AND content_id = p_id
         AND view_day = current_date AND viewer_hash = v_viewer_hash;
      RETURN false;
    END IF;
  END IF;

  RETURN true;
END
$function$;

REVOKE ALL ON FUNCTION public.count_content_view(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.count_content_view(text, uuid, text) TO anon, authenticated;

-- Server-side search and sorting. Returning the existing public catalogue view
-- preserves its approved-shop/media rules and its security-invoker behavior.
CREATE OR REPLACE FUNCTION public.catalog_search(
  p_text text DEFAULT NULL,
  p_rayon text DEFAULT NULL,
  p_sub text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_min_price bigint DEFAULT NULL,
  p_max_price bigint DEFAULT NULL,
  p_audience text DEFAULT NULL,
  p_promo boolean DEFAULT false,
  p_stock boolean DEFAULT false,
  p_verified boolean DEFAULT false,
  p_video boolean DEFAULT false,
  p_min_rating numeric DEFAULT NULL,
  p_bundle_offer boolean DEFAULT false,
  p_sort text DEFAULT 'relevance',
  p_limit integer DEFAULT 60,
  p_offset integer DEFAULT 0
)
RETURNS SETOF public.catalog_products
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT cp.*
  FROM public.catalog_products AS cp
  WHERE
    (NULLIF(btrim(p_text), '') IS NULL
      OR cp.title ILIKE '%' || btrim(p_text) || '%'
      OR COALESCE(cp.description, '') ILIKE '%' || btrim(p_text) || '%'
      OR COALESCE(cp.shop_name, '') ILIKE '%' || btrim(p_text) || '%'
      OR COALESCE(cp.category_label, '') ILIKE '%' || btrim(p_text) || '%')
    AND (p_rayon IS NULL OR cp.rayon_slug = p_rayon)
    AND (p_sub IS NULL OR cp.category_slug = p_sub)
    AND (p_city IS NULL OR lower(COALESCE(cp.shop_city, '')) = lower(p_city))
    AND (p_min_price IS NULL OR COALESCE(cp.min_price_cents, cp.base_price_cents) >= p_min_price)
    AND (p_max_price IS NULL OR COALESCE(cp.min_price_cents, cp.base_price_cents) <= p_max_price)
    AND (p_audience IS NULL OR cp.audience = p_audience OR cp.audience = 'mixte')
    AND (NOT COALESCE(p_promo, false)
      OR (cp.compare_at_cents > COALESCE(cp.min_price_cents, cp.base_price_cents)
          AND cp.compare_at_cents > 0))
    AND (NOT COALESCE(p_stock, false) OR COALESCE(cp.total_stock, 0) > 0)
    AND (NOT COALESCE(p_verified, false) OR COALESCE(cp.shop_verified, false))
    AND (NOT COALESCE(p_video, false) OR NULLIF(cp.video_path, '') IS NOT NULL)
    AND (p_min_rating IS NULL
      OR (COALESCE(cp.rating_count, 0) > 0 AND cp.rating_avg >= p_min_rating))
    AND (NOT COALESCE(p_bundle_offer, false) OR EXISTS (
      SELECT 1
      FROM public.product_variants AS pv
      WHERE pv.product_id = cp.id
        AND pv.stock > 0
        AND (
          (pv.lot3_cents > 0 AND pv.lot3_cents < pv.price_cents * 3)
          OR (pv.lot12_cents > 0 AND pv.lot12_cents < pv.price_cents * 12)
        )
    ))
  ORDER BY
    CASE WHEN p_sort = 'price_asc'
      THEN COALESCE(cp.min_price_cents, cp.base_price_cents) END ASC NULLS LAST,
    CASE WHEN p_sort = 'price_desc'
      THEN COALESCE(cp.min_price_cents, cp.base_price_cents) END DESC NULLS LAST,
    CASE WHEN p_sort = 'best_selling' THEN COALESCE(cp.sold_count, 0) END DESC,
    CASE WHEN p_sort = 'most_viewed' THEN COALESCE(cp.views, 0) END DESC,
    CASE WHEN p_sort = 'top_rated' THEN cp.rating_avg END DESC NULLS LAST,
    CASE WHEN p_sort = 'best_discount'
      THEN (cp.compare_at_cents - COALESCE(cp.min_price_cents, cp.base_price_cents))::numeric
        / NULLIF(cp.compare_at_cents, 0) END DESC NULLS LAST,
    CASE WHEN p_sort = 'relevance' AND NULLIF(btrim(p_text), '') IS NOT NULL THEN
      (CASE
        WHEN lower(cp.title) = lower(btrim(p_text)) THEN 10000
        WHEN cp.title ILIKE '%' || btrim(p_text) || '%' THEN 5000
        WHEN COALESCE(cp.description, '') ILIKE '%' || btrim(p_text) || '%' THEN 1200
        ELSE 0
      END)
      + LEAST(COALESCE(cp.sold_count, 0), 10000) * 5
      + COALESCE(cp.rating_avg, 0) * 10
      + LEAST(COALESCE(cp.views, 0), 10000) / 100.0
    END DESC,
    CASE WHEN p_sort = 'top_rated' THEN COALESCE(cp.rating_count, 0) END DESC,
    cp.published_at DESC NULLS LAST,
    cp.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 60), 1), 200)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
$function$;

REVOKE ALL ON FUNCTION public.catalog_search(
  text, text, text, text, bigint, bigint, text,
  boolean, boolean, boolean, boolean, numeric, boolean, text, integer, integer
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalog_search(
  text, text, text, text, bigint, bigint, text,
  boolean, boolean, boolean, boolean, numeric, boolean, text, integer, integer
) TO anon, authenticated;

-- Excel-compatible files in private buyer/seller conversations.
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS attachment_filename text;

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_attachment_fields_check;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_attachment_fields_check
  CHECK (
    (
      attachment_path IS NULL
      AND attachment_mime IS NULL
      AND attachment_size_bytes IS NULL
      AND attachment_filename IS NULL
    )
    OR
    (
      attachment_path IS NOT NULL
      AND attachment_mime IN (
        'image/jpeg','image/png','image/webp',
        'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','audio/aac',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel','text/csv'
      )
      AND attachment_size_bytes BETWEEN 1 AND 5242880
      AND (attachment_filename IS NULL OR char_length(trim(attachment_filename)) BETWEEN 1 AND 160)
      AND attachment_path ~* (
        '^' || sender_id::text || '/' || conversation_id::text ||
        '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|webm|ogg|m4a|mp3|wav|aac|xlsx|xls|csv)$'
      )
      AND (
        (attachment_mime = 'image/jpeg' AND attachment_path ~* '[.](jpg|jpeg)$')
        OR (attachment_mime = 'image/png' AND attachment_path ~* '[.]png$')
        OR (attachment_mime = 'image/webp' AND attachment_path ~* '[.]webp$')
        OR (attachment_mime = 'audio/webm' AND attachment_path ~* '[.]webm$')
        OR (attachment_mime = 'audio/ogg' AND attachment_path ~* '[.]ogg$')
        OR (attachment_mime = 'audio/mp4' AND attachment_path ~* '[.]m4a$')
        OR (attachment_mime = 'audio/mpeg' AND attachment_path ~* '[.]mp3$')
        OR (attachment_mime = 'audio/wav' AND attachment_path ~* '[.]wav$')
        OR (attachment_mime = 'audio/aac' AND attachment_path ~* '[.]aac$')
        OR (attachment_mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' AND attachment_path ~* '[.]xlsx$')
        OR (attachment_mime = 'application/vnd.ms-excel' AND attachment_path ~* '[.]xls$')
        OR (attachment_mime = 'text/csv' AND attachment_path ~* '[.]csv$')
      )
    )
  );

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'message-attachments', 'message-attachments', false, 5242880,
  ARRAY[
    'image/jpeg','image/png','image/webp',
    'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','audio/aac',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel','text/csv'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY[
      'image/jpeg','image/png','image/webp',
      'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','audio/aac',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel','text/csv'
    ];

DROP POLICY IF EXISTS message_attachments_upload_sender ON storage.objects;

CREATE POLICY message_attachments_upload_sender
ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'message-attachments'
  AND split_part(name, '/', 1) = auth.uid()::text
  AND array_length(string_to_array(name, '/'), 1) = 3
  AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND split_part(name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webm|ogg|m4a|mp3|wav|aac|xlsx|xls|csv)$'
  AND public.in_conversation(split_part(name, '/', 2)::uuid)
);
