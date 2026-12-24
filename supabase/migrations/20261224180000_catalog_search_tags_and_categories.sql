-- Additive catalogue search/tagging and taxonomy expansion.
-- The existing catalog_search RPC remains untouched for older app versions.
BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS search_tags text[] NOT NULL DEFAULT ARRAY[]::text[];

CREATE INDEX IF NOT EXISTS products_search_tags_gin_idx
  ON public.products USING gin (search_tags);

-- Add 3 new top-level catalogue areas without changing existing category IDs.
WITH incoming(slug, label) AS (
  VALUES
    ('alimentation', 'Alimentation et boissons'),
    ('auto-moto', 'Auto et moto'),
    ('sports-loisirs', 'Sports et loisirs')
),
base AS (
  SELECT COALESCE(MAX(position), 0) AS max_position
  FROM public.categories
  WHERE parent_id IS NULL
)
INSERT INTO public.categories (
  parent_id, slug, label, position, measure_profile, is_active,
  product_types, sale_units, wholesale_units, audiences, audience_required,
  variant_axes, show_condition, barcode_kind
)
SELECT
  NULL,
  incoming.slug,
  incoming.label,
  (base.max_position + ROW_NUMBER() OVER (ORDER BY incoming.slug))::integer,
  'none',
  true,
  ARRAY['physical']::text[],
  ARRAY['piece']::text[],
  ARRAY['lot','douzaine','paquet','carton','caisse']::text[],
  ARRAY[]::text[],
  false,
  ARRAY[]::text[],
  true,
  'none'
FROM incoming CROSS JOIN base
ON CONFLICT (slug) DO NOTHING;

-- Add specific subcategories under existing and new catalogue areas.
WITH incoming(
  parent_slug, slug, label, measure_profile, sale_units, variant_axes, barcode_kind
) AS (
  VALUES
    ('mode','mode-manteaux-vestes','Manteaux et vestes','haut',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('mode','mode-sweats-pulls','Pulls et sweats','haut',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('mode','mode-jeans','Jeans','bas',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('mode','mode-lingerie','Lingerie et sous-vêtements','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('mode','mode-pyjamas','Pyjamas et vêtements de nuit','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('mode','mode-sport','Vêtements de sport','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('mode','mode-costumes','Costumes et tenues habillées','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('mode','mode-chemises','Chemises et blouses','haut',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),

    ('chaussures','chaussures-sport','Chaussures de sport','chaussure',ARRAY['paire']::text[],ARRAY['size','color']::text[],'none'),
    ('chaussures','chaussures-bottes','Bottes et bottines','chaussure',ARRAY['paire']::text[],ARRAY['size','color']::text[],'none'),
    ('chaussures','chaussures-mocassins','Mocassins et chaussures habillées','chaussure',ARRAY['paire']::text[],ARRAY['size','color']::text[],'none'),
    ('chaussures','chaussures-enfant','Chaussures enfant','chaussure',ARRAY['paire']::text[],ARRAY['size','color']::text[],'none'),

    ('sacs','sacs-portefeuilles','Portefeuilles et porte-cartes','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),
    ('sacs','sacs-voyage','Sacs de voyage et valises','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),
    ('sacs','sacs-accessoires','Accessoires de mode','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),
    ('sacs','sacs-pochettes','Pochettes et petits sacs','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),

    ('tech','tech-jeux-video','Consoles et jeux vidéo','none',ARRAY['piece']::text[],ARRAY['storage','color']::text[],'none'),
    ('tech','tech-tv','Télévisions et vidéoprojecteurs','none',ARRAY['piece']::text[],ARRAY['size']::text[],'ean'),
    ('tech','tech-photo','Appareils photo et vidéo','none',ARRAY['piece']::text[],ARRAY['storage','color']::text[],'ean'),
    ('tech','tech-montres','Montres connectées','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),
    ('tech','tech-composants','Informatique et composants','none',ARRAY['piece']::text[],ARRAY['storage']::text[],'ean'),
    ('tech','tech-imprimantes','Imprimantes et bureautique','none',ARRAY['piece']::text[],ARRAY['color']::text[],'ean'),

    ('beaute','beaute-visage','Soins du visage','none',ARRAY['piece']::text[],ARRAY['volume']::text[],'none'),
    ('beaute','beaute-hygiene','Hygiène et soins personnels','none',ARRAY['piece']::text[],ARRAY['volume']::text[],'none'),
    ('beaute','beaute-rasage','Rasage et barbe','none',ARRAY['piece']::text[],ARRAY['volume']::text[],'none'),
    ('beaute','beaute-appareils','Appareils et accessoires beauté','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),

    ('maison','maison-meubles','Meubles','none',ARRAY['piece']::text[],ARRAY['color','length']::text[],'none'),
    ('maison','maison-literie','Literie et linge de maison','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('maison','maison-luminaires','Éclairage et luminaires','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),
    ('maison','maison-rangement','Rangement et organisation','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('maison','maison-nettoyage','Nettoyage et entretien','none',ARRAY['piece']::text[],ARRAY['volume']::text[],'none'),
    ('maison','maison-salle-bain','Salle de bain','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),

    ('bebe','bebe-puericulture','Puériculture et poussettes','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),
    ('bebe','bebe-repas','Repas et alimentation bébé','none',ARRAY['piece']::text[],ARRAY['volume']::text[],'none'),
    ('bebe','bebe-ecole','Fournitures scolaires enfant','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),
    ('bebe','bebe-couches','Couches et hygiène bébé','none',ARRAY['piece']::text[],ARRAY['size']::text[],'none'),
    ('bebe','bebe-chaussures','Chaussures enfant','chaussure',ARRAY['paire']::text[],ARRAY['size','color']::text[],'none'),

    ('autre','autre-musique','Instruments de musique','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),
    ('autre','autre-animaux','Animaux et accessoires','none',ARRAY['piece']::text[],ARRAY['size']::text[],'none'),
    ('autre','autre-bureau','Bureau et papeterie','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),
    ('autre','autre-plein-air','Loisirs et plein air','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),

    ('alimentation','alimentation-epicerie','Épicerie et produits secs','none',ARRAY['piece','kg','lb']::text[],ARRAY[]::text[],'ean'),
    ('alimentation','alimentation-boissons','Boissons','none',ARRAY['piece','litre','bouteille']::text[],ARRAY['volume']::text[],'ean'),
    ('alimentation','alimentation-fruits-legumes','Fruits et légumes','none',ARRAY['piece','kg','lb']::text[],ARRAY[]::text[],'none'),
    ('alimentation','alimentation-snacks','Snacks et confiseries','none',ARRAY['piece']::text[],ARRAY[]::text[],'ean'),
    ('alimentation','alimentation-laitiers','Produits laitiers et frais','none',ARRAY['piece','litre']::text[],ARRAY['volume']::text[],'ean'),
    ('alimentation','alimentation-conserves','Conserves et bocaux','none',ARRAY['piece']::text[],ARRAY[]::text[],'ean'),

    ('auto-moto','auto-pieces','Pièces détachées auto et moto','none',ARRAY['piece']::text[],ARRAY['size']::text[],'none'),
    ('auto-moto','auto-accessoires','Accessoires automobile','none',ARRAY['piece']::text[],ARRAY['color']::text[],'none'),
    ('auto-moto','auto-pneus','Pneus et roues','none',ARRAY['piece']::text[],ARRAY['size']::text[],'none'),
    ('auto-moto','auto-moto-equipement','Équipements moto et sécurité','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('auto-moto','auto-fluides','Huiles et liquides automobiles','none',ARRAY['piece','litre']::text[],ARRAY['volume']::text[],'none'),

    ('sports-loisirs','sport-fitness','Fitness et musculation','none',ARRAY['piece']::text[],ARRAY['size','weight']::text[],'none'),
    ('sports-loisirs','sport-ballons','Ballons et sports collectifs','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('sports-loisirs','sport-velo','Vélos et mobilité sportive','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none'),
    ('sports-loisirs','sport-camping','Camping et randonnée','none',ARRAY['piece']::text[],ARRAY['size','weight']::text[],'none'),
    ('sports-loisirs','sport-equipements','Équipements et accessoires sportifs','none',ARRAY['piece']::text[],ARRAY['size','color']::text[],'none')
),
parents AS (
  SELECT p.id, p.slug,
    COALESCE(MAX(c.position), 0) AS max_position
  FROM public.categories p
  LEFT JOIN public.categories c ON c.parent_id = p.id
  GROUP BY p.id, p.slug
)
INSERT INTO public.categories (
  parent_id, slug, label, position, measure_profile, is_active,
  product_types, sale_units, wholesale_units, audiences, audience_required,
  variant_axes, show_condition, barcode_kind
)
SELECT
  parents.id,
  incoming.slug,
  incoming.label,
  (parents.max_position + ROW_NUMBER() OVER (PARTITION BY parents.id ORDER BY incoming.slug))::integer,
  incoming.measure_profile,
  true,
  ARRAY['physical']::text[],
  incoming.sale_units,
  ARRAY['lot','douzaine','paquet','sachet','carton','caisse','sac']::text[],
  CASE
    WHEN parents.slug = 'mode' THEN ARRAY['femme','homme','mixte']::text[]
    WHEN parents.slug = 'chaussures' THEN ARRAY['femme','homme','enfant','mixte']::text[]
    WHEN parents.slug = 'bebe' THEN ARRAY['enfant']::text[]
    ELSE ARRAY[]::text[]
  END,
  parents.slug IN ('mode','chaussures','bebe'),
  incoming.variant_axes,
  true,
  incoming.barcode_kind
FROM incoming
JOIN parents ON parents.slug = incoming.parent_slug
ON CONFLICT (slug) DO NOTHING;

-- Search API v2 is separate to avoid breaking older installed clients.
CREATE OR REPLACE FUNCTION public.catalog_search_v2(
  p_text text DEFAULT NULL,
  p_rayon text DEFAULT NULL,
  p_sub text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_min_price bigint DEFAULT NULL,
  p_max_price bigint DEFAULT NULL,
  p_audience text DEFAULT NULL,
  p_promo boolean DEFAULT false,
  p_stock boolean DEFAULT false,
  p_verified boolean DEFAULT false,
  p_video boolean DEFAULT false,
  p_min_rating numeric DEFAULT NULL,
  p_bundle_offer boolean DEFAULT false,
  p_sort text DEFAULT 'relevance',
  p_limit integer DEFAULT 60,
  p_offset integer DEFAULT 0,
  p_delivery_24h boolean DEFAULT false,
  p_delivery_48h boolean DEFAULT false,
  p_free_delivery boolean DEFAULT false,
  p_badged boolean DEFAULT false
)
RETURNS SETOF public.catalog_products
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public', 'extensions', 'pg_temp'
AS $function$
  SELECT cp.*
  FROM public.catalog_products AS cp
  JOIN public.products AS p ON p.id = cp.id
  LEFT JOIN public.shop_delivery AS sd ON sd.shop_id = cp.shop_id
  WHERE
    (
      NULLIF(btrim(p_text), '') IS NULL
      OR (
        char_length(btrim(p_text)) = 1
        AND (
          extensions.unaccent(COALESCE(cp.title, '')) ILIKE extensions.unaccent(btrim(p_text)) || '%'
          OR EXISTS (
            SELECT 1
            FROM regexp_split_to_table(extensions.unaccent(COALESCE(cp.title, '')), '[^[:alnum:]]+') AS words(word)
            WHERE words.word ILIKE extensions.unaccent(btrim(p_text)) || '%'
          )
          OR extensions.unaccent(COALESCE(cp.category_label, '')) ILIKE extensions.unaccent(btrim(p_text)) || '%'
          OR extensions.unaccent(COALESCE(cp.rayon_label, '')) ILIKE extensions.unaccent(btrim(p_text)) || '%'
          OR extensions.unaccent(COALESCE(cp.shop_name, '')) ILIKE extensions.unaccent(btrim(p_text)) || '%'
          OR EXISTS (
            SELECT 1 FROM unnest(COALESCE(p.search_tags, ARRAY[]::text[])) AS tags(tag)
            WHERE extensions.unaccent(tags.tag) ILIKE extensions.unaccent(btrim(p_text)) || '%'
          )
        )
      )
      OR (
        char_length(btrim(p_text)) > 1
        AND (
          extensions.unaccent(cp.title) ILIKE '%' || extensions.unaccent(btrim(p_text)) || '%'
          OR extensions.unaccent(COALESCE(cp.description, '')) ILIKE '%' || extensions.unaccent(btrim(p_text)) || '%'
          OR extensions.unaccent(COALESCE(cp.shop_name, '')) ILIKE '%' || extensions.unaccent(btrim(p_text)) || '%'
          OR extensions.unaccent(COALESCE(cp.category_label, '')) ILIKE '%' || extensions.unaccent(btrim(p_text)) || '%'
          OR extensions.unaccent(COALESCE(cp.rayon_label, '')) ILIKE '%' || extensions.unaccent(btrim(p_text)) || '%'
          OR EXISTS (
            SELECT 1 FROM unnest(COALESCE(p.search_tags, ARRAY[]::text[])) AS tags(tag)
            WHERE extensions.unaccent(tags.tag) ILIKE '%' || extensions.unaccent(btrim(p_text)) || '%'
          )
        )
      )
    )
    AND (p_rayon IS NULL OR cp.rayon_slug = p_rayon)
    AND (p_sub IS NULL OR cp.category_slug = p_sub)
    AND (p_city IS NULL OR lower(COALESCE(cp.shop_city, '')) = lower(p_city))
    AND (p_min_price IS NULL OR COALESCE(cp.min_price_cents, cp.base_price_cents) >= p_min_price)
    AND (p_max_price IS NULL OR COALESCE(cp.min_price_cents, cp.base_price_cents) <= p_max_price)
    AND (p_audience IS NULL OR cp.audience = p_audience OR cp.audience = 'mixte')
    AND (NOT COALESCE(p_promo, false)
      OR (cp.compare_at_cents > COALESCE(cp.min_price_cents, cp.base_price_cents)
          AND cp.compare_at_cents > 0))
    AND (NOT COALESCE(p_stock, false) OR COALESCE(cp.total_stock, 0) > 0)
    AND (NOT COALESCE(p_verified, false) OR COALESCE(cp.shop_verified, false))
    AND (NOT COALESCE(p_video, false) OR NULLIF(cp.video_path, '') IS NOT NULL)
    AND (p_min_rating IS NULL
      OR (COALESCE(cp.rating_count, 0) > 0 AND cp.rating_avg >= p_min_rating))
    AND (NOT COALESCE(p_bundle_offer, false) OR EXISTS (
      SELECT 1
      FROM public.product_variants AS pv
      WHERE pv.product_id = cp.id
        AND pv.stock > 0
        AND (
          (pv.lot3_cents > 0 AND pv.lot3_cents < pv.price_cents * 3)
          OR (pv.lot12_cents > 0 AND pv.lot12_cents < pv.price_cents * 12)
        )
    ))
    AND (NOT COALESCE(p_delivery_24h, false) OR
      regexp_replace(lower(extensions.unaccent(COALESCE(sd.delay_label, ''))), '[^a-z0-9]+', '', 'g')
        IN ('24h','24heures','moinsde24heures','1jour','moinsde1jour'))
    AND (NOT COALESCE(p_delivery_48h, false) OR
      regexp_replace(lower(extensions.unaccent(COALESCE(sd.delay_label, ''))), '[^a-z0-9]+', '', 'g')
        IN ('24h','24heures','moinsde24heures','1jour','moinsde1jour',
            '48h','48heures','moinsde48h','moinsde48heures','2jours','moinsde2jours','1a2jours'))
    AND (NOT COALESCE(p_free_delivery, false) OR
      CASE
        WHEN p.ship_mode = 'included' THEN true
        WHEN p.ship_mode = 'fee' THEN COALESCE(p.ship_fee_cents, sd.fee_cents, -1) = 0
        WHEN p.ship_mode IS NULL AND sd.mode = 'included' THEN true
        WHEN p.ship_mode IS NULL AND sd.mode = 'separate' THEN COALESCE(sd.fee_cents, -1) = 0
        ELSE false
      END)
    AND (NOT COALESCE(p_badged, false)
      OR COALESCE(cp.shop_founder, false) OR COALESCE(cp.shop_verified, false))
  ORDER BY
    CASE WHEN p_sort = 'price_asc' THEN COALESCE(cp.min_price_cents, cp.base_price_cents) END ASC NULLS LAST,
    CASE WHEN p_sort = 'price_desc' THEN COALESCE(cp.max_price_cents, cp.base_price_cents) END DESC NULLS LAST,
    CASE WHEN p_sort = 'best_selling' THEN COALESCE(cp.sold_count, 0) END DESC,
    CASE WHEN p_sort = 'most_viewed' THEN COALESCE(cp.views, 0) END DESC,
    CASE WHEN p_sort = 'top_rated' THEN cp.rating_avg END DESC NULLS LAST,
    CASE WHEN p_sort = 'most_reviewed' THEN COALESCE(cp.rating_count, 0) END DESC,
    CASE WHEN p_sort = 'best_discount'
      THEN (cp.compare_at_cents - COALESCE(cp.min_price_cents, cp.base_price_cents))::numeric
        / NULLIF(cp.compare_at_cents, 0) END DESC NULLS LAST,
    CASE WHEN p_sort = 'oldest' THEN cp.published_at END ASC NULLS LAST,
    CASE WHEN p_sort = 'more_colors' THEN COALESCE(cp.colors_count, 0) END DESC,
    CASE WHEN p_sort = 'most_stocked' THEN COALESCE(cp.total_stock, 0) END DESC,
    CASE WHEN p_sort = 'newest_shop' THEN cp.shop_since END DESC NULLS LAST,
    CASE WHEN p_sort = 'title_az' THEN lower(cp.title) END ASC NULLS LAST,
    CASE WHEN p_sort = 'title_za' THEN lower(cp.title) END DESC NULLS LAST,
    CASE WHEN p_sort = 'relevance' AND NULLIF(btrim(p_text), '') IS NOT NULL THEN
      (CASE
        WHEN lower(extensions.unaccent(cp.title)) = lower(extensions.unaccent(btrim(p_text))) THEN 10000
        WHEN extensions.unaccent(cp.title) ILIKE extensions.unaccent(btrim(p_text)) || '%' THEN 8000
        WHEN char_length(btrim(p_text)) > 1
          AND extensions.unaccent(cp.title) ILIKE '%' || extensions.unaccent(btrim(p_text)) || '%' THEN 5000
        WHEN EXISTS (
          SELECT 1 FROM unnest(COALESCE(p.search_tags, ARRAY[]::text[])) AS tags(tag)
          WHERE extensions.unaccent(tags.tag) ILIKE '%' || extensions.unaccent(btrim(p_text)) || '%'
        ) THEN 2800
        WHEN char_length(btrim(p_text)) > 1
          AND extensions.unaccent(COALESCE(cp.description, '')) ILIKE '%' || extensions.unaccent(btrim(p_text)) || '%' THEN 1200
        ELSE 0
      END)
      + LEAST(COALESCE(cp.sold_count, 0), 10000) * 5
      + COALESCE(cp.rating_avg, 0) * 10
      + LEAST(COALESCE(cp.views, 0), 10000) / 100.0
    END DESC,
    CASE WHEN p_sort = 'top_rated' THEN COALESCE(cp.rating_count, 0) END DESC,
    cp.published_at DESC NULLS LAST,
    cp.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 60), 1), 200)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
$function$;

REVOKE ALL ON FUNCTION public.catalog_search_v2(
  text, text, text, text, bigint, bigint, text,
  boolean, boolean, boolean, boolean, numeric, boolean, text, integer, integer,
  boolean, boolean, boolean, boolean
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.catalog_search_v2(
  text, text, text, text, bigint, bigint, text,
  boolean, boolean, boolean, boolean, numeric, boolean, text, integer, integer,
  boolean, boolean, boolean, boolean
) TO anon, authenticated;

COMMIT;
