-- Disposable fixture used only by GitHub Actions. Never run against production.
DO $role$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $role$;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE SCHEMA private;

CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;

CREATE TABLE public.profiles(
  id uuid PRIMARY KEY,
  first_name text,
  last_name text,
  phone text,
  department text,
  age integer,
  is_blocked boolean NOT NULL DEFAULT false
);
CREATE TABLE public.shops(
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  name text,
  department text
);
CREATE TABLE public.categories(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid,
  slug text UNIQUE NOT NULL,
  label text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  measure_profile text,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.products(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  category_id uuid,
  title text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'draft',
  is_demo boolean NOT NULL DEFAULT false,
  cod_ok boolean NOT NULL DEFAULT false,
  ship_mode text,
  ship_fee_cents bigint,
  base_price_cents bigint NOT NULL DEFAULT 0,
  max_per_buyer integer
);
CREATE TABLE public.product_variants(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  size text,
  color text,
  price_cents bigint NOT NULL DEFAULT 0,
  lot3_cents bigint,
  lot12_cents bigint,
  stock integer NOT NULL DEFAULT 0,
  measures jsonb,
  is_default boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0
);
CREATE TABLE public.product_images(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  variant_id uuid,
  storage_path text NOT NULL,
  color text,
  is_primary boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0
);
CREATE TABLE public.orders(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL DEFAULT ('T-'||replace(gen_random_uuid()::text,'-','')),
  buyer_id uuid NOT NULL,
  shop_id uuid NOT NULL,
  payment_method text,
  payment_ref text,
  payment_status text NOT NULL DEFAULT 'unpaid',
  subtotal_cents bigint NOT NULL DEFAULT 0,
  shipping_cents bigint NOT NULL DEFAULT 0,
  total_cents bigint NOT NULL DEFAULT 0,
  delivery_mode text,
  delivered_by text,
  delivery_fee_cents bigint NOT NULL DEFAULT 0,
  ship_name text,
  ship_phone text,
  ship_department text,
  ship_city text,
  ship_landmark text,
  note text,
  status text NOT NULL DEFAULT 'pending',
  fulfillment_state text NOT NULL DEFAULT 'pending_payment',
  delivered_at timestamptz,
  seller_decision text,
  seller_decided_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.order_items(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  title text NOT NULL,
  variant_label text,
  image_path text,
  unit_price_cents bigint NOT NULL,
  qty integer NOT NULL,
  line_total_cents bigint NOT NULL
);
CREATE TABLE public.order_events(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  status text NOT NULL,
  actor_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.app_settings(key text PRIMARY KEY,value text NOT NULL);
CREATE TABLE public.shop_payment(shop_id uuid PRIMARY KEY,moncash boolean,natcash boolean);
CREATE TABLE public.shop_delivery(
  shop_id uuid PRIMARY KEY,
  mode text,
  fee_cents bigint,
  allows_pickup boolean,
  dept_fees jsonb,
  delay_label text
);
CREATE TABLE public.addresses(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  full_name text,
  phone text,
  department text,
  city text,
  landmark text
);

CREATE TABLE storage.buckets(
  id text PRIMARY KEY,
  name text NOT NULL,
  public boolean NOT NULL DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
CREATE TABLE storage.objects(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL,
  name text NOT NULL UNIQUE
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA public,auth,storage,private TO authenticated;
GRANT SELECT ON public.products,public.shops,public.orders,public.order_items TO authenticated;
GRANT SELECT,INSERT,DELETE ON storage.objects TO authenticated;

CREATE FUNCTION public.owns_shop(p_shop uuid)
RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT EXISTS(SELECT 1 FROM public.shops s WHERE s.id=p_shop AND s.owner_id=auth.uid()) $$;
CREATE FUNCTION public.owns_product(p_product uuid)
RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT EXISTS(
  SELECT 1 FROM public.products p JOIN public.shops s ON s.id=p.shop_id
  WHERE p.id=p_product AND s.owner_id=auth.uid()
) $$;
CREATE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.shop_is_public(p_shop uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.line_total(p_price bigint,p_lot3 bigint,p_lot12 bigint,p_qty integer)
RETURNS bigint LANGUAGE plpgsql IMMUTABLE
AS $$
DECLARE
  remain integer := p_qty;
  result bigint := 0;
BEGIN
  IF p_qty < 1 THEN RETURN 0; END IF;
  IF p_lot12 IS NOT NULL THEN result := result + (remain/12)*p_lot12; remain := remain%12; END IF;
  IF p_lot3 IS NOT NULL THEN result := result + (remain/3)*p_lot3; remain := remain%3; END IF;
  RETURN result + remain*p_price;
END
$$;
CREATE FUNCTION public.order_use_relay(p_order uuid,p_relay uuid)
RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
