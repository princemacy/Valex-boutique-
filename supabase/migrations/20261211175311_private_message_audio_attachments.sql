-- Enable private audio attachments in the existing participant-only message bucket.
-- Existing image permissions and per-conversation path isolation remain enforced.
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
      AND attachment_mime IN (
        'image/jpeg','image/png','image/webp',
        'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','audio/aac'
      )
      AND attachment_size_bytes BETWEEN 1 AND 5242880
      AND attachment_path ~* (
        '^' || sender_id::text || '/' || conversation_id::text ||
        '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|webm|ogg|m4a|mp3|wav|aac)$'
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
      )
    )
  );

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES (
  'message-attachments','message-attachments',false,5242880,
  ARRAY['image/jpeg','image/png','image/webp','audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','audio/aac']
)
ON CONFLICT (id) DO UPDATE
SET public=false,
    file_size_limit=5242880,
    allowed_mime_types=ARRAY['image/jpeg','image/png','image/webp','audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','audio/aac'];

DROP POLICY IF EXISTS message_attachments_upload_sender ON storage.objects;
CREATE POLICY message_attachments_upload_sender
ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id='message-attachments'
  AND name ~* (
    '^' || auth.uid()::text ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|webm|ogg|m4a|mp3|wav|aac)$'
  )
  AND public.in_conversation(split_part(name,'/',2)::uuid)
);
