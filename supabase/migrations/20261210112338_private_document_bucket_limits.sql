-- KYC and courier documents remain private and are capped to the existing
-- server-side storage quota. Restrict Storage MIME types to the formats already
-- accepted by storage_mime_kind() and storage_path_allowed().
UPDATE storage.buckets
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','application/pdf']
WHERE id IN ('id-docs','courier-docs');
