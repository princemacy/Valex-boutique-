-- Keep cached author avatars in the video feed aligned with the canonical profile.
-- The profile table remains the source of truth; this trigger never rewrites media paths.
CREATE OR REPLACE FUNCTION public.sync_video_post_author_avatar_after_profile_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.avatar_url IS DISTINCT FROM OLD.avatar_url THEN
    UPDATE public.video_posts
       SET author_avatar_url = NEW.avatar_url
     WHERE user_id = NEW.id
       AND author_avatar_url IS DISTINCT FROM NEW.avatar_url;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_video_post_author_avatar_after_profile_change()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_sync_video_post_avatar ON public.profiles;
CREATE TRIGGER profiles_sync_video_post_avatar
AFTER UPDATE OF avatar_url ON public.profiles
FOR EACH ROW
WHEN (OLD.avatar_url IS DISTINCT FROM NEW.avatar_url)
EXECUTE FUNCTION public.sync_video_post_author_avatar_after_profile_change();
