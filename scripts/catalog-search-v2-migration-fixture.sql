-- Extra fixture objects needed to exercise catalog_search_v2 against a disposable PostgreSQL.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;

ALTER TABLE public.products
  ADD COLUMN shop_id uuid,
  ADD COLUMN max_price_cents bigint,
  ADD COLUMN shop_founder boolean NOT NULL DEFAULT false,
  ADD COLUMN colors_count integer NOT NULL DEFAULT 0,
  ADD COLUMN shop_since timestamptz,
  ADD COLUMN rayon_label text,
  ADD COLUMN ship_mode text,
  ADD COLUMN ship_fee_cents bigint;

CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES public.categories(id),
  slug text NOT NULL UNIQUE,
  label text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  measure_profile text NOT NULL DEFAULT 'none',
  is_active boolean NOT NULL DEFAULT true,
  product_types text[] NOT NULL DEFAULT ARRAY['physical']::text[],
  sale_units text[] NOT NULL DEFAULT ARRAY['piece']::text[],
  wholesale_units text[] NOT NULL DEFAULT ARRAY['lot']::text[],
  audiences text[] NOT NULL DEFAULT ARRAY[]::text[],
  audience_required boolean NOT NULL DEFAULT false,
  variant_axes text[] NOT NULL DEFAULT ARRAY[]::text[],
  show_condition boolean NOT NULL DEFAULT true,
  barcode_kind text NOT NULL DEFAULT 'none'
);

INSERT INTO public.categories (slug,label,position,measure_profile,product_types,sale_units,wholesale_units,audiences,audience_required,variant_axes,show_condition,barcode_kind)
VALUES
 ('mode','Vêtements',1,'none',ARRAY['physical'],ARRAY['piece'],ARRAY['lot'],ARRAY['femme','homme','mixte'],true,ARRAY['size','color'],true,'none'),
 ('chaussures','Chaussures',2,'chaussure',ARRAY['physical'],ARRAY['paire'],ARRAY['lot'],ARRAY['femme','homme','enfant','mixte'],true,ARRAY['size','color'],true,'none'),
 ('sacs','Sacs',3,'sac',ARRAY['physical'],ARRAY['piece'],ARRAY['lot'],ARRAY[]::text[],false,ARRAY['color'],true,'none'),
 ('tech','Électronique',4,'none',ARRAY['physical'],ARRAY['piece'],ARRAY['lot'],ARRAY[]::text[],false,ARRAY['storage'],true,'ean'),
 ('beaute','Beauté',5,'none',ARRAY['physical'],ARRAY['piece'],ARRAY['lot'],ARRAY[]::text[],false,ARRAY['volume'],true,'none'),
 ('maison','Maison',6,'none',ARRAY['physical'],ARRAY['piece'],ARRAY['lot'],ARRAY[]::text[],false,ARRAY['color'],true,'none'),
 ('bebe','Bébé',7,'enfant',ARRAY['physical'],ARRAY['piece'],ARRAY['lot'],ARRAY['enfant'],true,ARRAY['size','color'],true,'none'),
 ('autre','Autres',8,'none',ARRAY['physical'],ARRAY['piece'],ARRAY['lot'],ARRAY[]::text[],false,ARRAY[]::text[],true,'none');

CREATE TABLE public.shop_delivery (
  shop_id uuid PRIMARY KEY,
  delay_label text,
  mode text,
  fee_cents bigint
);

UPDATE public.products
SET
  title='Nike Air Force 1',
  description='Baskets Nike Air Force 1 blanches',
  shop_name='Boutique Sport',
  category_label='Chaussures de sport',
  category_slug='chaussures-sport',
  rayon_slug='chaussures',
  rayon_label='Chaussures',
  shop_city='Cap-Haïtien',
  audience='mixte',
  total_stock=8,
  shop_verified=false,
  sold_count=5,
  rating_avg=4.8,
  rating_count=18,
  min_price_cents=1000,
  max_price_cents=1200,
  shop_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  shop_founder=true,
  colors_count=2,
  shop_since=now()-interval '2 years',
  ship_mode='included',
  ship_fee_cents=0
WHERE id='11111111-1111-4111-8111-111111111111';

UPDATE public.products
SET
  title='Veste légère',
  description='Veste légère pour tous les jours',
  shop_name='Boutique Mode',
  category_label='Manteaux et vestes',
  category_slug='mode-manteaux-vestes',
  rayon_slug='mode',
  rayon_label='Vêtements',
  shop_city='Port-au-Prince',
  audience='mixte',
  total_stock=4,
  shop_verified=false,
  sold_count=20,
  rating_avg=3.9,
  rating_count=7,
  min_price_cents=2500,
  max_price_cents=3000,
  shop_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
  shop_founder=false,
  colors_count=1,
  shop_since=now()-interval '1 year',
  ship_mode='fee',
  ship_fee_cents=200
WHERE id='22222222-2222-4222-8222-222222222222';

INSERT INTO public.shop_delivery(shop_id,delay_label,mode,fee_cents)
VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','48 heures','included',0),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','24 heures','separate',200);

-- Keep the original view columns in the same order, then append fields for the v2 RPC.
CREATE OR REPLACE VIEW public.catalog_products AS
SELECT
  id,title,description,shop_name,category_label,category_slug,rayon_slug,shop_city,
  min_price_cents,base_price_cents,compare_at_cents,audience,total_stock,shop_verified,
  video_path,rating_avg,rating_count,sold_count,views,published_at,
  shop_id,max_price_cents,shop_founder,colors_count,shop_since,rayon_label
FROM public.products
WHERE status='published';

GRANT SELECT ON public.catalog_products TO anon, authenticated;
