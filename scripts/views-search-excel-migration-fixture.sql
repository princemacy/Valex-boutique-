CREATE ROLE anon;
CREATE ROLE authenticated;

CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA storage;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $auth$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$auth$;

CREATE TABLE private.rpc_limits (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  hits integer NOT NULL DEFAULT 0
);

CREATE OR REPLACE FUNCTION private.take_limit(p_bucket text,p_max integer,p_window interval DEFAULT interval '10 minutes')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'private','pg_temp'
AS $limit$
DECLARE
  hdr json := '{}'::json;
  ip text;
  k text;
  n integer;
BEGIN
  BEGIN
    hdr := coalesce(nullif(current_setting('request.headers',true),''),'{}')::json;
  EXCEPTION WHEN others THEN hdr := '{}'::json;
  END;
  ip := nullif(btrim(hdr->>'cf-connecting-ip'),'');
  IF ip IS NOT NULL THEN
    k := 'ip:' || md5(host(ip::inet));
  ELSIF auth.uid() IS NOT NULL THEN
    k := 'user:' || auth.uid()::text;
  ELSE
    k := 'anon';
  END IF;
  INSERT INTO private.rpc_limits AS rl(key,window_start,hits)
  VALUES (p_bucket || ':' || k,now(),1)
  ON CONFLICT (key) DO UPDATE SET
    hits=CASE WHEN rl.window_start < now()-p_window THEN 1 ELSE rl.hits+1 END,
    window_start=CASE WHEN rl.window_start < now()-p_window THEN now() ELSE rl.window_start END
  RETURNING hits INTO n;
  IF n>p_max THEN RAISE EXCEPTION 'Trop de demandes. Réessayez dans quelques minutes.'; END IF;
END
$limit$;


GRANT USAGE ON SCHEMA auth, storage TO anon, authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;

CREATE TABLE public.products (
  id uuid PRIMARY KEY,
  status text NOT NULL,
  views bigint NOT NULL DEFAULT 0,
  base_price_cents bigint NOT NULL,
  min_price_cents bigint,
  compare_at_cents bigint,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  title text NOT NULL,
  description text,
  shop_name text,
  category_label text,
  category_slug text,
  rayon_slug text,
  shop_city text,
  audience text,
  total_stock integer NOT NULL DEFAULT 0,
  shop_verified boolean NOT NULL DEFAULT false,
  video_path text,
  rating_avg numeric,
  rating_count integer NOT NULL DEFAULT 0,
  sold_count bigint NOT NULL DEFAULT 0
);

CREATE TABLE public.product_view_days (
  product_id uuid NOT NULL,
  day date NOT NULL DEFAULT current_date,
  n bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, day)
);

CREATE TABLE public.video_posts (
  id uuid PRIMARY KEY,
  moderation_status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.product_variants (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES public.products(id),
  price_cents bigint NOT NULL,
  lot3_cents bigint,
  lot12_cents bigint,
  stock integer NOT NULL DEFAULT 0
);

CREATE TABLE public.messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  body text,
  ref_product uuid,
  attachment_path text,
  attachment_mime text,
  attachment_size_bytes bigint
);

CREATE TABLE storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL,
  public boolean NOT NULL DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[]
);

CREATE TABLE storage.objects (
  bucket_id text NOT NULL,
  name text NOT NULL
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.in_conversation(p_conversation uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$ SELECT true $$;

CREATE VIEW public.catalog_products AS
SELECT
  id,title,description,shop_name,category_label,category_slug,rayon_slug,shop_city,
  min_price_cents,base_price_cents,compare_at_cents,audience,total_stock,shop_verified,
  video_path,rating_avg,rating_count,sold_count,views,published_at
FROM public.products
WHERE status='published';

GRANT SELECT ON public.catalog_products TO anon, authenticated;
GRANT SELECT ON public.product_variants TO anon, authenticated;
GRANT INSERT ON storage.objects TO authenticated;
