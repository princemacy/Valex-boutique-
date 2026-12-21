-- Minimal disposable PostgreSQL fixture for shop_stats Pro authorization.
DO $roles$
BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END
$roles$;
DO $roles$
BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END
$roles$;
DO $roles$
BEGIN
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
EXCEPTION WHEN duplicate_object THEN NULL;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO PUBLIC;
GRANT EXECUTE ON FUNCTION auth.uid() TO PUBLIC;

CREATE TABLE public.shops (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL UNIQUE,
  pro_until timestamptz
);
CREATE TABLE public.products (
  id uuid PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES public.shops(id),
  title text NOT NULL,
  views bigint NOT NULL DEFAULT 0
);
CREATE TABLE public.product_view_days (
  product_id uuid NOT NULL REFERENCES public.products(id),
  day date NOT NULL,
  n bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, day)
);
CREATE TABLE public.orders (
  id uuid PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES public.shops(id),
  buyer_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  total_cents bigint NOT NULL DEFAULT 0,
  status text NOT NULL,
  ship_department text
);
CREATE TABLE public.order_items (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id),
  product_id uuid NOT NULL REFERENCES public.products(id),
  qty integer NOT NULL
);
CREATE TABLE public.follows (
  id uuid PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES public.shops(id)
);
CREATE TABLE public.product_wants (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES public.products(id)
);

INSERT INTO public.shops (id, owner_id, pro_until) VALUES
  ('00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', NULL),
  ('00000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', now() + interval '30 days');

INSERT INTO public.products (id, shop_id, title, views) VALUES
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Produit non-Pro', 1),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', 'Produit Pro', 2);

INSERT INTO public.product_view_days (product_id, day, n) VALUES
  ('20000000-0000-4000-8000-000000000001', current_date, 1),
  ('20000000-0000-4000-8000-000000000002', current_date, 2);

INSERT INTO public.orders (id, shop_id, buyer_id, created_at, total_cents, status, ship_department) VALUES
  ('30000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', now(), 12000, 'paid', 'Nord'),
  ('30000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002', now(), 15000, 'paid', 'Ouest');

INSERT INTO public.order_items (id, order_id, product_id, qty) VALUES
  ('50000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 1),
  ('50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 1);

INSERT INTO public.follows (id, shop_id) VALUES
  ('60000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001');

INSERT INTO public.product_wants (id, product_id) VALUES
  ('70000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'),
  ('70000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002');
