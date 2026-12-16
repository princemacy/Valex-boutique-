DROP POLICY IF EXISTS video_post_comments_insert_self ON public.video_post_comments;

CREATE POLICY video_post_comments_insert_self
ON public.video_post_comments
AS PERMISSIVE
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND char_length(btrim(content)) BETWEEN 1 AND 500
  AND EXISTS (
    SELECT 1
    FROM public.video_posts p
    WHERE p.id = video_post_comments.post_id
      AND p.moderation_status = 'published'
  )
  AND (
    parent_id IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.video_post_comments parent
      WHERE parent.id = video_post_comments.parent_id
        AND parent.post_id = video_post_comments.post_id
        AND parent.parent_id IS NULL
    )
  )
);
