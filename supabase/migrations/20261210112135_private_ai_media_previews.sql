-- Keep AI-generated image drafts private until a seller explicitly publishes them.
-- No client-facing storage.objects policies are created: the Edge Function's
-- service-role client is the only writer and issues short-lived signed previews.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ai-private-media',
  'ai-private-media',
  false,
  5242880,
  ARRAY['image/png']
)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Defense in depth: remove any accidental direct grants/policies previously
-- attached to this bucket. A private bucket without a SELECT policy cannot be
-- read by anon/authenticated clients; the Edge Function signs preview URLs.
DROP POLICY IF EXISTS ai_private_media_client_read ON storage.objects;
DROP POLICY IF EXISTS ai_private_media_client_upload ON storage.objects;
DROP POLICY IF EXISTS ai_private_media_client_update ON storage.objects;
DROP POLICY IF EXISTS ai_private_media_client_delete ON storage.objects;
