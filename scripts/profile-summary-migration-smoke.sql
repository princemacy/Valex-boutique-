\set ON_ERROR_STOP on

INSERT INTO public.profiles (id, username, first_name, last_name, is_verified, geo_lat, geo_lng, phone, email, is_blocked)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'alice', 'Alice', 'Creator', true, 19.7, -72.2, '+50911111111', 'alice@example.test', false),
  ('22222222-2222-4222-8222-222222222222', 'bob', 'Bob', 'Follower', false, 18.5, -72.3, '+50922222222', 'bob@example.test', false),
  ('33333333-3333-4333-8333-333333333333', 'carol', 'Carol', 'Follower', false, 18.6, -72.4, '+50933333333', 'carol@example.test', false),
  ('44444444-4444-4444-8444-444444444444', 'blocked', 'Blocked', 'Profile', false, 18.0, -72.0, '+50944444444', 'blocked@example.test', true);

INSERT INTO public.shops (id, owner_id, name, slug, is_active, status, is_demo)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'Alice Boutique', 'alice-boutique', true, 'approved', false);

INSERT INTO public.video_posts (id, user_id, moderation_status)
VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 'published'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '11111111-1111-4111-8111-111111111111', 'pending'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '22222222-2222-4222-8222-222222222222', 'published');

INSERT INTO public.video_post_likes (post_id, user_id)
VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '33333333-3333-4333-8333-333333333333'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '44444444-4444-4444-8444-444444444444'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '33333333-3333-4333-8333-333333333333'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '33333333-3333-4333-8333-333333333333');

INSERT INTO public.video_creator_follows (follower_id, creator_id)
VALUES
  ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111'),
  ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111'),
  ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222');

SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;
DO $test$
DECLARE summary jsonb;
BEGIN
  summary := public.profile_summary('alice');
  IF summary IS NULL THEN RAISE EXCEPTION 'Public profile summary was not returned'; END IF;
  IF summary->>'display_name' <> 'Alice Creator' THEN RAISE EXCEPTION 'Unexpected display name'; END IF;
  IF (summary->>'follower_count')::integer <> 2 THEN RAISE EXCEPTION 'Follower count must use video_creator_follows'; END IF;
  IF (summary->>'following_count')::integer <> 1 THEN RAISE EXCEPTION 'Following count is incorrect'; END IF;
  IF (summary->>'total_likes')::integer <> 3 THEN RAISE EXCEPTION 'Only likes on published videos should be counted'; END IF;
  IF summary->>'is_following' <> 'true' THEN RAISE EXCEPTION 'Viewer follow state is incorrect'; END IF;
  IF summary->>'is_verified' <> 'true' THEN RAISE EXCEPTION 'Verification badge was not returned'; END IF;
  IF summary->>'shop_id' <> 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' THEN RAISE EXCEPTION 'Approved public shop was not included'; END IF;
  IF summary ? 'geo_lat' OR summary ? 'geo_lng' OR summary ? 'phone' OR summary ? 'email' THEN
    RAISE EXCEPTION 'Private location or contact information leaked';
  END IF;
  IF public.profile_summary('blocked') IS NOT NULL THEN RAISE EXCEPTION 'Blocked profile must not be exposed'; END IF;
  IF public.profile_summary('44444444-4444-4444-8444-444444444444') IS NOT NULL THEN
    RAISE EXCEPTION 'Blocked profile lookup by UUID must also be denied';
  END IF;
  IF NOT has_function_privilege('anon', 'public.profile_summary(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous profile viewing must be supported';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.profile_summary(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated profile viewing must be supported';
  END IF;
  IF (SELECT count(*) FROM pg_class WHERE oid IN ('public.profiles'::regclass, 'public.video_posts'::regclass, 'public.video_creator_follows'::regclass) AND relrowsecurity) <> 3 THEN
    RAISE EXCEPTION 'Existing RLS must remain enabled';
  END IF;
END
$test$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '', false);
SET ROLE anon;
DO $anonymous$
DECLARE summary jsonb;
BEGIN
  summary := public.profile_summary('alice');
  IF summary IS NULL OR summary->>'is_following' <> 'false' THEN
    RAISE EXCEPTION 'Anonymous viewer must receive public counters but no follow state';
  END IF;
  IF (summary->>'total_likes')::integer <> 3 THEN
    RAISE EXCEPTION 'Anonymous public likes counter is incorrect';
  END IF;
END
$anonymous$;
RESET ROLE;
