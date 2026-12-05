-- Correct private chat attachment path validation. Use [.] for a literal
-- extension separator so it behaves consistently with PostgreSQL POSIX regexes.

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_attachment_fields_check;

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
        '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$'
      )
      AND (
        (attachment_mime = 'image/jpeg' AND attachment_path ~* '[.](jpg|jpeg)$')
        OR (attachment_mime = 'image/png' AND attachment_path ~* '[.]png$')
        OR (attachment_mime = 'image/webp' AND attachment_path ~* '[.]webp$')
      )
    )
  );

DROP POLICY IF EXISTS message_attachments_upload_sender ON storage.objects;

CREATE POLICY message_attachments_upload_sender
ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'message-attachments'
  AND name ~* (
    '^' || auth.uid()::text ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$'
  )
  AND public.in_conversation(split_part(name, '/', 2)::uuid)
);

-- This is an internal RLS helper. Authenticated participants need it for
-- storage policies; anonymous clients do not.
REVOKE ALL ON FUNCTION public.in_conversation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.in_conversation(uuid) TO authenticated;

-- Preserve rate limiting without marking a write-capable function STABLE.
CREATE OR REPLACE FUNCTION public.shop_missing(s uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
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
