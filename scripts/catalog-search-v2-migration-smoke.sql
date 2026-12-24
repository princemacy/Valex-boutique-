\set ON_ERROR_STOP on

UPDATE public.products
SET search_tags = ARRAY[
  'air force one','nike air force 1','baskets','sneakers','tenis','chaussures de sport'
]::text[]
WHERE id='11111111-1111-4111-8111-111111111111';

DO $$
DECLARE
  found_id uuid;
  category_count integer;
BEGIN
  SELECT id INTO found_id
  FROM public.catalog_search_v2(p_text=>'air force one')
  LIMIT 1;
  IF found_id IS DISTINCT FROM '11111111-1111-4111-8111-111111111111'::uuid THEN
    RAISE EXCEPTION 'AI tag search did not find Nike Air Force 1';
  END IF;

  SELECT id INTO found_id
  FROM public.catalog_search_v2(p_text=>'V')
  LIMIT 1;
  IF found_id IS DISTINCT FROM '22222222-2222-4222-8222-222222222222'::uuid THEN
    RAISE EXCEPTION 'one-character prefix search did not find Vêtements / Veste';
  END IF;

  SELECT id INTO found_id
  FROM public.catalog_search_v2(p_sort=>'price_desc')
  LIMIT 1;
  IF found_id IS DISTINCT FROM '22222222-2222-4222-8222-222222222222'::uuid THEN
    RAISE EXCEPTION 'price descending sort is incorrect';
  END IF;

  SELECT id INTO found_id
  FROM public.catalog_search_v2(p_sort=>'best_selling')
  LIMIT 1;
  IF found_id IS DISTINCT FROM '22222222-2222-4222-8222-222222222222'::uuid THEN
    RAISE EXCEPTION 'best-selling sort is incorrect';
  END IF;

  SELECT id INTO found_id
  FROM public.catalog_search_v2(p_sort=>'top_rated')
  LIMIT 1;
  IF found_id IS DISTINCT FROM '11111111-1111-4111-8111-111111111111'::uuid THEN
    RAISE EXCEPTION 'best-rated sort is incorrect';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.catalog_search_v2(p_delivery_24h=>true)
    WHERE id='22222222-2222-4222-8222-222222222222'
  ) THEN RAISE EXCEPTION '24-hour delivery filter missed its product'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.catalog_search_v2(p_delivery_48h=>true)
    WHERE id='11111111-1111-4111-8111-111111111111'
  ) THEN RAISE EXCEPTION '48-hour delivery filter missed its product'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.catalog_search_v2(p_free_delivery=>true)
    WHERE id='11111111-1111-4111-8111-111111111111'
  ) THEN RAISE EXCEPTION 'free delivery filter missed its product'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.catalog_search_v2(p_badged=>true)
    WHERE id='11111111-1111-4111-8111-111111111111'
  ) THEN RAISE EXCEPTION 'shop badge filter missed founder badge'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.catalog_search_v2(p_free_delivery=>true)
    WHERE id='22222222-2222-4222-8222-222222222222'
  ) THEN RAISE EXCEPTION 'free delivery filter returned a charged delivery'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.catalog_search_v2(p_delivery_48h=>true)
    WHERE id='22222222-2222-4222-8222-222222222222'
  ) THEN RAISE EXCEPTION '48-hour delivery filter returned a 24-hour/charged product incorrectly'; END IF;

  SELECT count(*) INTO category_count
  FROM public.categories
  WHERE slug IN ('alimentation','auto-moto','sports-loisirs');
  IF category_count <> 3 THEN RAISE EXCEPTION 'expected 3 new root categories, got %',category_count; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='mode-manteaux-vestes') THEN
    RAISE EXCEPTION 'clothing taxonomy did not include jackets';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='alimentation-boissons') THEN
    RAISE EXCEPTION 'food taxonomy did not include beverages';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='auto-pieces') THEN
    RAISE EXCEPTION 'auto taxonomy did not include spare parts';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='sport-fitness') THEN
    RAISE EXCEPTION 'sports taxonomy did not include fitness';
  END IF;
END
$$;

SELECT
  (SELECT count(*) FROM public.categories) AS categories_after_taxonomy,
  (SELECT count(*) FROM public.products WHERE cardinality(search_tags)>0) AS tagged_products,
  (SELECT count(*) FROM public.catalog_search_v2(p_text=>'air force one')) AS tag_search_results;
