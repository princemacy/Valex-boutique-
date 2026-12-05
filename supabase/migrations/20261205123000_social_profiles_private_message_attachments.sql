-- VAlex social profiles, buyer/store follow rules and private message photos.
-- Keep the profiles table private: the public RPC below returns only safe fields.

CREATE OR REPLACE FUNCTION public.public_profile(p_username text)
RETURNS TABLE (
  username text,
  display_name text,
  avatar_url text,
  profile_type text,
  follower_count bigint,
  following_count bigint,
  has_shop boolean,
  shop_name text,
  shop_slug text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
BEGIN
  PERFORM private.take_limit('public_profile', 300, interval '10 minutes');
  IF p_username IS NULL OR length(trim(p_username)) < 3 OR length(trim(p_username)) > 24 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.username::text,
    COALESCE(
      NULLIF(trim(concat_ws(' ', NULLIF(p.first_name, ''), NULLIF(p.last_name, ''))), ''),
      p.username
    )::text,
    p.avatar_url::text,
    CASE WHEN sh.id IS NULL THEN 'buyer' ELSE 'shop' END::text,
    CASE
      WHEN sh.id IS NOT NULL AND sh.is_active AND sh.status::text = 'approved'
        THEN (SELECT count(*) FROM public.follows f WHERE f.shop_id = sh.id)
      ELSE 0::bigint
    END,
    CASE
      WHEN sh.id IS NULL
        THEN (SELECT count(*) FROM public.follows f WHERE f.user_id = p.id)
      ELSE 0::bigint
    END,
    (sh.id IS NOT NULL),
    CASE WHEN sh.is_active AND sh.status::text = 'approved' THEN sh.name::text ELSE NULL::text END,
    CASE WHEN sh.is_active AND sh.status::text = 'approved' THEN sh.slug::text ELSE NULL::text END
  FROM public.profiles p
  LEFT JOIN LATERAL (
    SELECT s.id, s.name, s.slug, s.status, s.is_active
    FROM public.shops s
    WHERE s.owner_id = p.id
    ORDER BY s.created_at DESC
    LIMIT 1
  ) sh ON true
  WHERE lower(p.username) = lower(trim(p_username))
    AND NOT p.is_blocked
  LIMIT 1;
END
$function$;

REVOKE ALL ON FUNCTION public.public_profile(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_profile(text) TO anon, authenticated;

-- A store owner cannot follow other stores; buyer accounts can follow only
-- approved, active stores. Historical follows remain removable by their owner.
DROP POLICY IF EXISTS "suivis: les siens" ON public.follows;
DROP POLICY IF EXISTS follows_select_own ON public.follows;
DROP POLICY IF EXISTS follows_insert_buyer_only ON public.follows;
DROP POLICY IF EXISTS follows_delete_own ON public.follows;

CREATE POLICY follows_select_own
ON public.follows
FOR SELECT TO authenticated
USING (user_id = auth.uid());

CREATE POLICY follows_insert_buyer_only
ON public.follows
FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND NOT EXISTS (
    SELECT 1 FROM public.shops own_shop WHERE own_shop.owner_id = auth.uid()
  )
  AND EXISTS (
    SELECT 1 FROM public.shops followed_shop
    WHERE followed_shop.id = shop_id
      AND followed_shop.is_active
      AND followed_shop.status::text = 'approved'
  )
);

CREATE POLICY follows_delete_own
ON public.follows
FOR DELETE TO authenticated
USING (user_id = auth.uid());

-- Sellers can prepare products while a shop is in review. This does not
-- make them public: the existing RLS policies still require shop approval.
CREATE OR REPLACE FUNCTION public.shop_missing(s uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.owns_shop(s) OR public.is_admin()) THEN
    RAISE EXCEPTION 'Accès refusé.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.shops WHERE id = s) THEN
    RETURN '["boutique"]'::jsonb;
  END IF;

  RETURN '[]'::jsonb;
END
$function$;

REVOKE ALL ON FUNCTION public.shop_missing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_missing(uuid) TO authenticated;

-- Private storage for conversation images. Each object is scoped to one
-- sender and one conversation, readable only by its participants.
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS attachment_path text,
  ADD COLUMN IF NOT EXISTS attachment_mime text,
  ADD COLUMN IF NOT EXISTS attachment_size_bytes bigint;

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_body_check;
ALTER TABLE public.messages
  ADD CONSTRAINT messages_body_check
  CHECK (
    length(trim(body)) <= 2000
    AND (length(trim(body)) >= 1 OR attachment_path IS NOT NULL)
  );

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_attachment_fields_check;
ALTER TABLE public.messages
  ADD CONSTRAINT messages_attachment_fields_check
  CHECK (
    (
      attachment_path IS NULL
      AND attachment_mime IS NULL
      AND attachment_size_bytes IS NULL
    )
    OR
    (
      attachment_path IS NOT NULL
      AND attachment_mime IN ('image/jpeg', 'image/png', 'image/webp')
      AND attachment_size_bytes BETWEEN 1 AND 5242880
      AND attachment_path ~* (
        '^' || sender_id::text || '/' || conversation_id::text ||
        '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
      )
      AND (
        (attachment_mime = 'image/jpeg' AND attachment_path ~* '\.(jpg|jpeg)$')
        OR (attachment_mime = 'image/png' AND attachment_path ~* '\.png$')
        OR (attachment_mime = 'image/webp' AND attachment_path ~* '\.webp$')
      )
    )
  );

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('message-attachments', 'message-attachments', false, 5242880,
        ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS message_attachments_read_participants ON storage.objects;
DROP POLICY IF EXISTS message_attachments_upload_sender ON storage.objects;
DROP POLICY IF EXISTS message_attachments_delete_sender ON storage.objects;

CREATE POLICY message_attachments_read_participants
ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'message-attachments'
  AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.in_conversation(split_part(name, '/', 2)::uuid)
);

CREATE POLICY message_attachments_upload_sender
ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'message-attachments'
  AND name ~* (
    '^' || auth.uid()::text ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
  )
  AND public.in_conversation(split_part(name, '/', 2)::uuid)
);

CREATE POLICY message_attachments_delete_sender
ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'message-attachments'
  AND split_part(name, '/', 1) = auth.uid()::text
  AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.in_conversation(split_part(name, '/', 2)::uuid)
);

-- A photo-only message should still create a meaningful inbox preview and alert.
CREATE OR REPLACE FUNCTION public.after_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM public.conversations WHERE id = NEW.conversation_id;
  UPDATE public.conversations
  SET last_text = COALESCE(NULLIF(left(trim(NEW.body), 120), ''), 'Photo jointe'),
      last_at = NEW.created_at,
      buyer_unread = CASE WHEN NEW.sender_id = c.buyer_id THEN buyer_unread ELSE buyer_unread + 1 END,
      seller_unread = CASE WHEN NEW.sender_id = c.buyer_id THEN seller_unread + 1 ELSE seller_unread END
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public.alert_messages()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE c record; owner uuid; dest uuid;
BEGIN
  SELECT * INTO c FROM public.conversations WHERE id = NEW.conversation_id;
  SELECT owner_id INTO owner FROM public.shops WHERE id = c.shop_id;
  dest := CASE WHEN NEW.sender_id = c.buyer_id THEN owner ELSE c.buyer_id END;
  PERFORM public.push_to(
    dest,
    'Nouveau message sur VAlex',
    COALESCE(NULLIF(left(trim(NEW.body), 140), ''), 'Photo jointe'),
    'speech_balloon'
  );
  RETURN NEW;
END
$function$;
