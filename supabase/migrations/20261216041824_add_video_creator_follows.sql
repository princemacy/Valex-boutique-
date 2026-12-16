CREATE TABLE public.video_creator_follows (
  follower_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  creator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT video_creator_follows_pkey PRIMARY KEY (follower_id, creator_id),
  CONSTRAINT video_creator_follows_no_self CHECK (follower_id <> creator_id)
);

ALTER TABLE public.video_creator_follows ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON TABLE public.video_creator_follows TO authenticated;

CREATE POLICY video_creator_follows_select_self
ON public.video_creator_follows
FOR SELECT TO authenticated
USING (follower_id = (SELECT auth.uid()));

CREATE POLICY video_creator_follows_insert_self
ON public.video_creator_follows
FOR INSERT TO authenticated
WITH CHECK (
  follower_id = (SELECT auth.uid())
  AND creator_id <> (SELECT auth.uid())
);

CREATE POLICY video_creator_follows_delete_self
ON public.video_creator_follows
FOR DELETE TO authenticated
USING (follower_id = (SELECT auth.uid()));
