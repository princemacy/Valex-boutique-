-- Exercises the audience-normalization migration on a disposable database.
DO $smoke$
DECLARE
  v_audience text;
  v_message text;
  v_id uuid;
BEGIN
  SELECT audience INTO v_audience
  FROM public.products
  WHERE id='20000000-0000-0000-0000-000000000001';
  IF v_audience IS DISTINCT FROM 'femme' THEN
    RAISE EXCEPTION 'Legacy female subcategory was not backfilled to femme: %',v_audience;
  END IF;

  SELECT audience INTO v_audience
  FROM public.products
  WHERE id='20000000-0000-0000-0000-000000000003';
  IF v_audience IS DISTINCT FROM 'enfant' THEN
    RAISE EXCEPTION 'Legacy baby category was not backfilled to enfant: %',v_audience;
  END IF;

  SELECT audience INTO v_audience
  FROM public.products
  WHERE id='20000000-0000-0000-0000-000000000006';
  IF v_audience IS DISTINCT FROM 'enfant' THEN
    RAISE EXCEPTION 'Legacy child metadata was not backfilled to enfant: %',v_audience;
  END IF;

  -- A missing audience on a gender-specific category is safely derived.
  INSERT INTO public.products(category_id,status)
  VALUES ('10000000-0000-0000-0000-000000000006','published')
  RETURNING audience INTO v_audience;
  IF v_audience IS DISTINCT FROM 'femme' THEN
    RAISE EXCEPTION 'Female shoe audience was not derived: %',v_audience;
  END IF;

  INSERT INTO public.products(category_id,status)
  VALUES ('10000000-0000-0000-0000-000000000007','published')
  RETURNING audience INTO v_audience;
  IF v_audience IS DISTINCT FROM 'homme' THEN
    RAISE EXCEPTION 'Male shoe audience was not derived: %',v_audience;
  END IF;

  -- Child metadata alone derives Enfant even in a generic category.
  INSERT INTO public.products(category_id,kid_gender,age_group,status)
  VALUES ('10000000-0000-0000-0000-000000000004','fille','4-7','published')
  RETURNING audience INTO v_audience;
  IF v_audience IS DISTINCT FROM 'enfant' THEN
    RAISE EXCEPTION 'Child markers did not derive enfant: %',v_audience;
  END IF;

  -- Unisex adult products remain valid in a generic clothing category.
  INSERT INTO public.products(category_id,audience,status)
  VALUES ('10000000-0000-0000-0000-000000000004','mixte','published')
  RETURNING audience INTO v_audience;
  IF v_audience IS DISTINCT FROM 'mixte' THEN
    RAISE EXCEPTION 'Unisex audience was not preserved: %',v_audience;
  END IF;

  -- A draft in a general clothing category may remain unclassified.
  INSERT INTO public.products(category_id,status)
  VALUES ('10000000-0000-0000-0000-000000000004','draft')
  RETURNING id INTO v_id;
  UPDATE public.products SET status='published' WHERE id=v_id;
  RAISE EXCEPTION 'Publishing an unclassified clothing product should fail';
EXCEPTION
  WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message = 'Publishing an unclassified clothing product should fail' THEN
      RAISE;
    END IF;
    IF position('public cible' IN lower(v_message)) = 0 THEN
      RAISE;
    END IF;
END;
$smoke$;

-- Separate block for invalid category/public combinations.
DO $invalid$
DECLARE
  v_message text;
BEGIN
  BEGIN
    INSERT INTO public.products(category_id,audience,status)
    VALUES ('10000000-0000-0000-0000-000000000003','femme','published');
    RAISE EXCEPTION 'Expected male subcategory/public mismatch to fail';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message = 'Expected male subcategory/public mismatch to fail' THEN RAISE; END IF;
    IF position('réservé au public' IN lower(v_message)) = 0 THEN RAISE; END IF;
  END;

  BEGIN
    INSERT INTO public.products(category_id,audience,kid_gender,status)
    VALUES ('10000000-0000-0000-0000-000000000004','homme','garcon','draft');
    RAISE EXCEPTION 'Expected child markers/adult audience mismatch to fail';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message = 'Expected child markers/adult audience mismatch to fail' THEN RAISE; END IF;
    IF position('exigent le public enfant' IN lower(v_message)) = 0 THEN RAISE; END IF;
  END;

  BEGIN
    INSERT INTO public.products(category_id,audience,status)
    VALUES ('10000000-0000-0000-0000-000000000002','mixte','published');
    RAISE EXCEPTION 'Expected unisex value in a female-only category to fail';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message = 'Expected unisex value in a female-only category to fail' THEN RAISE; END IF;
    IF position('réservé au public' IN lower(v_message)) = 0 THEN RAISE; END IF;
  END;
END;
$invalid$;

SELECT 'product audience migration smoke tests passed' AS result;
