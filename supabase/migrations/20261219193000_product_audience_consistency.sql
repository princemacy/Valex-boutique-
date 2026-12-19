BEGIN;

-- Backfill only unambiguous legacy rows. Conflicting metadata is checked
-- below and causes this migration to stop rather than silently reclassify it.
UPDATE public.products AS p
SET audience = CASE
  WHEN c.slug IN ('mode-hauts-femme','mode-bas-femme','chaussures-femme') THEN 'femme'
  WHEN c.slug IN ('mode-hauts-homme','mode-bas-homme','chaussures-homme') THEN 'homme'
  WHEN c.slug = 'bebe' OR parent.slug = 'bebe' THEN 'enfant'
  WHEN p.kid_gender IS NOT NULL OR p.age_group IS NOT NULL THEN 'enfant'
  ELSE p.audience
END
FROM public.categories AS c
LEFT JOIN public.categories AS parent ON parent.id = c.parent_id
WHERE p.category_id = c.id
  AND p.audience IS NULL
  AND (
    c.slug IN (
      'mode-hauts-femme','mode-bas-femme','chaussures-femme',
      'mode-hauts-homme','mode-bas-homme','chaussures-homme','bebe'
    )
    OR parent.slug = 'bebe'
    OR p.kid_gender IS NOT NULL
    OR p.age_group IS NOT NULL
  );

DO $audience_preflight$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM public.products AS p
  JOIN public.categories AS c ON c.id = p.category_id
  LEFT JOIN public.categories AS parent ON parent.id = c.parent_id
  WHERE
    (c.slug IN ('mode-hauts-femme','mode-bas-femme','chaussures-femme')
      AND p.audience IS DISTINCT FROM 'femme')
    OR (c.slug IN ('mode-hauts-homme','mode-bas-homme','chaussures-homme')
      AND p.audience IS DISTINCT FROM 'homme')
    OR ((c.slug = 'bebe' OR parent.slug = 'bebe')
      AND p.audience IS DISTINCT FROM 'enfant')
    OR ((p.kid_gender IS NOT NULL OR p.age_group IS NOT NULL)
      AND p.audience IS DISTINCT FROM 'enfant')
    OR (p.status::text = 'published'
      AND coalesce(parent.slug,c.slug) IN ('mode','chaussures')
      AND p.audience IS NULL);

  IF conflict_count > 0 THEN
    RAISE EXCEPTION
      'Migration audience arrêtée : % produit(s) ont une catégorie, un public ou des marqueurs enfant incohérents. Corrigez ces fiches avant de relancer.',
      conflict_count;
  END IF;
END;
$audience_preflight$;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_child_metadata_requires_enfant;

ALTER TABLE public.products
  ADD CONSTRAINT products_child_metadata_requires_enfant
  CHECK (
    (kid_gender IS NULL AND age_group IS NULL)
    OR audience IS NOT DISTINCT FROM 'enfant'
  ) NOT VALID;

ALTER TABLE public.products
  VALIDATE CONSTRAINT products_child_metadata_requires_enfant;

CREATE OR REPLACE FUNCTION public.normalize_product_audience()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_category_slug text;
  v_rayon_slug text;
  v_expected_audience text;
BEGIN
  SELECT c.slug, coalesce(parent.slug,c.slug)
    INTO v_category_slug, v_rayon_slug
  FROM public.categories AS c
  LEFT JOIN public.categories AS parent ON parent.id = c.parent_id
  WHERE c.id = NEW.category_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La catégorie du produit est introuvable.';
  END IF;

  v_expected_audience := NULL;

  IF v_category_slug IN ('mode-hauts-femme','mode-bas-femme','chaussures-femme') THEN
    v_expected_audience := 'femme';
  ELSIF v_category_slug IN ('mode-hauts-homme','mode-bas-homme','chaussures-homme') THEN
    v_expected_audience := 'homme';
  ELSIF v_category_slug = 'bebe' OR v_rayon_slug = 'bebe' THEN
    v_expected_audience := 'enfant';
  END IF;

  -- Child-specific fields always mean the Enfant audience.
  IF NEW.kid_gender IS NOT NULL OR NEW.age_group IS NOT NULL THEN
    IF NEW.audience IS NULL THEN
      NEW.audience := 'enfant';
    ELSIF NEW.audience IS DISTINCT FROM 'enfant' THEN
      RAISE EXCEPTION
        'Les informations fille/garçon et les tranches d’âge exigent le public Enfant.';
    END IF;
  END IF;

  -- A gender-specific subcategory (or the baby/child ray) has one
  -- authoritative target. Missing values are derived; contradictions fail.
  IF v_expected_audience IS NOT NULL THEN
    IF NEW.audience IS NULL THEN
      NEW.audience := v_expected_audience;
    ELSIF NEW.audience IS DISTINCT FROM v_expected_audience THEN
      RAISE EXCEPTION
        'Ce sous-rayon est réservé au public %. Choisissez le bon public ou une autre catégorie.',
        CASE v_expected_audience
          WHEN 'femme' THEN 'Femme'
          WHEN 'homme' THEN 'Homme'
          ELSE 'Enfant'
        END;
    END IF;
  END IF;

  -- General Clothing and Shoes categories need an explicit audience
  -- before a product can enter the public marketplace.
  IF NEW.status::text = 'published'
    AND v_rayon_slug IN ('mode','chaussures')
    AND NEW.audience IS NULL
  THEN
    RAISE EXCEPTION
      'Sélectionnez le public cible avant de publier un vêtement ou une chaussure.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS products_normalize_audience ON public.products;

CREATE TRIGGER products_normalize_audience
BEFORE INSERT OR UPDATE OF category_id, audience, age_group, kid_gender, status
ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.normalize_product_audience();

COMMENT ON FUNCTION public.normalize_product_audience()
IS 'Keeps the published product audience consistent with gender-specific categories and child metadata.';

COMMENT ON CONSTRAINT products_child_metadata_requires_enfant ON public.products
IS 'A child gender or age range is valid only when the product audience is Enfant.';

COMMIT;
