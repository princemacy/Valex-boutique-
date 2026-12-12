BEGIN;

-- Identity documents, courier documents, relay photos, and support attachments
-- are private records. A staff role alone is not sufficient: require AAL2.
DROP POLICY IF EXISTS "identité: lire" ON storage.objects;
CREATE POLICY "identité: lire"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'id-docs'
  AND (
    (storage.foldername(name))[1] = auth.uid()::text
    OR (
      public.has_role(ARRAY['owner','admin'])
      AND public.current_aal() = 'aal2'
    )
  )
);

DROP POLICY IF EXISTS "livreurs docs: lire" ON storage.objects;
CREATE POLICY "livreurs docs: lire"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'courier-docs'
  AND (
    (storage.foldername(name))[1] = auth.uid()::text
    OR (
      public.has_role(ARRAY['owner','admin'])
      AND public.current_aal() = 'aal2'
    )
  )
);

DROP POLICY IF EXISTS relay_photo_read ON storage.objects;
CREATE POLICY relay_photo_read
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'relay-photos'
  AND (
    (
      public.has_role(ARRAY['owner','admin','moderator'])
      AND public.current_aal() = 'aal2'
    )
    OR (
      public.my_relay() IS NOT NULL
      AND name LIKE public.my_relay()::text || '/%'
    )
  )
);

DROP POLICY IF EXISTS media_staging_owner_delete ON storage.objects;
CREATE POLICY media_staging_owner_delete
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'media-staging'
  AND (
    (storage.foldername(name))[1] = auth.uid()::text
    OR (
      public.has_role(ARRAY['owner','admin','moderator'])
      AND public.current_aal() = 'aal2'
    )
  )
);

DROP POLICY IF EXISTS media_staging_owner_insert ON storage.objects;
CREATE POLICY media_staging_owner_insert
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'media-staging'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.storage_path_allowed('media-staging', name)
  AND EXISTS (
    SELECT 1
    FROM public.media_assets m
    WHERE m.bucket = 'media-staging'
      AND m.storage_path = objects.name
      AND m.uploaded_by = auth.uid()
      AND m.status = 'pending'
      AND m.deleted_at IS NULL
      AND (
        public.owns_shop(m.shop_id)
        OR (
          public.has_role(ARRAY['owner','admin','moderator'])
          AND public.current_aal() = 'aal2'
        )
        OR private.influencer_shop_has_permission(m.shop_id, 'media.manage')
      )
  )
);

DROP POLICY IF EXISTS media_staging_owner_read ON storage.objects;
CREATE POLICY media_staging_owner_read
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'media-staging'
  AND (
    (storage.foldername(name))[1] = auth.uid()::text
    OR (
      public.has_role(ARRAY['owner','admin','moderator'])
      AND public.current_aal() = 'aal2'
    )
    OR EXISTS (
      SELECT 1
      FROM public.media_assets m
      WHERE m.bucket = 'media-staging'
        AND m.storage_path = objects.name
        AND (
          public.owns_shop(m.shop_id)
          OR private.influencer_shop_has_permission(m.shop_id, 'media.manage')
        )
    )
  )
);

CREATE OR REPLACE FUNCTION public.can_access_ticket(p_ticket uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.support_tickets t
    WHERE t.id = p_ticket
      AND (
        t.requester_id = auth.uid()
        OR (
          public.has_role(ARRAY['owner','admin','secretary'])
          AND public.current_aal() = 'aal2'
        )
        OR (
          public.has_role(ARRAY['moderator'])
          AND public.current_aal() = 'aal2'
          AND t.assigned_to = auth.uid()
        )
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.can_access_ticket(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_ticket(uuid) TO authenticated;

COMMIT;
