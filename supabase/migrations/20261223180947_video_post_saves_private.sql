-- Saved video lists belong to their owner; unlike public likes, saves are private.
-- The public feed only needs the current authenticated user's saved post IDs.

ALTER TABLE public.video_post_saves ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS video_post_saves_read_published
  ON public.video_post_saves;
DROP POLICY IF EXISTS video_post_saves_read_self
  ON public.video_post_saves;

CREATE POLICY video_post_saves_read_self
  ON public.video_post_saves
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

REVOKE SELECT ON public.video_post_saves FROM anon;
REVOKE SELECT ON public.video_post_saves FROM PUBLIC;
GRANT SELECT ON public.video_post_saves TO authenticated;
