-- Synthetic minimum schema for the public profile summary RPC.
-- Runs only against an isolated PostgreSQL database in CI.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

CREATE FUNCTION private.take_limit(text, integer, interval) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN;
END
$$;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  username text UNIQUE,
  first_name text,
  last_name text,
  avatar_url text,
  is_verified boolean NOT NULL DEFAULT false,
  is_blocked boolean NOT NULL DEFAULT false,
  geo_lat numeric,
  geo_lng numeric,
  phone text,
  email text
);

CREATE TABLE public.shops (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  name text NOT NULL,
  slug text NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.video_posts (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  moderation_status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.video_post_likes (
  post_id uuid NOT NULL REFERENCES public.video_posts(id),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE public.video_creator_follows (
  follower_id uuid NOT NULL REFERENCES public.profiles(id),
  creator_id uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, creator_id),
  CHECK (follower_id <> creator_id)
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_post_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_creator_follows ENABLE ROW LEVEL SECURITY;
