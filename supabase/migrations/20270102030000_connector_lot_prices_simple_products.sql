-- Prix par 3 et par 12 par le connecteur, aussi pour un produit sans taille ni couleur.
-- Le site et le panier les acceptaient déjà ; seul valex_product_api_variant_update les refusait.
do $migration$
declare
  v_def text := pg_get_functiondef('public.valex_product_api_variant_update(uuid,uuid,uuid,jsonb)'::regprocedure);
  a1 constant text := 'IF p.id IS NULL OR p.is_demo OR NOT p.has_variants THEN
    RAISE EXCEPTION ''Produit avec variantes introuvable.'' USING ERRCODE=''42501'';
  END IF;';
  a2 constant text := '  UPDATE public.product_variants SET
    size=CASE';
begin
  if position('lot_total_check' in v_def) = 0 then
    if position(a1 in v_def) = 0 or position(a2 in v_def) = 0 then raise exception 'variant_update : repère introuvable'; end if;
    v_def := replace(v_def, a1, 'IF p.id IS NULL OR p.is_demo THEN
    RAISE EXCEPTION ''Produit introuvable.'' USING ERRCODE=''42501'';
  END IF;
  IF NOT p.has_variants AND (p_payload ? ''size'' OR p_payload ? ''color'' OR p_payload ? ''color_hex'') THEN
    RAISE EXCEPTION ''Ce produit est sans taille ni couleur : seuls son prix, son stock, ses mesures et ses prix par 3 ou par 12 sont modifiables ici.'' USING ERRCODE=''22023'';
  END IF;');
    v_def := replace(v_def, a2, '  -- lot_total_check : un lot se paie toujours moins cher que les pièces séparées.
  IF p_payload ?| ARRAY[''price_cents'',''lot3_cents'',''lot12_cents''] THEN
    DECLARE
      u bigint := CASE WHEN p_payload ? ''price_cents'' THEN (p_payload->>''price_cents'')::bigint ELSE v.price_cents END;
      l3 bigint := CASE WHEN p_payload ? ''lot3_cents'' THEN nullif(p_payload->>''lot3_cents'','''')::bigint ELSE v.lot3_cents END;
      l12 bigint := CASE WHEN p_payload ? ''lot12_cents'' THEN nullif(p_payload->>''lot12_cents'','''')::bigint ELSE v.lot12_cents END;
    BEGIN
      IF l3>=u*3 OR l12>=u*12 OR l12>l3*4 THEN
        RAISE EXCEPTION ''Indiquez le prix total du lot : 3 pièces doivent coûter moins que 3 fois le prix à l’unité, 12 pièces moins que 12 fois, et pas plus que 4 lots de 3.'' USING ERRCODE=''22023'';
      END IF;
    END;
  END IF;

' || a2);
    execute v_def;
  end if;

  -- Si le prix à l'unité baisse, un lot devenu plus cher que les pièces séparées est retiré.
  v_def := pg_get_functiondef('public.valex_product_api_product_update(uuid,uuid,jsonb)'::regprocedure);
  declare
    a3 constant text := '      stock=CASE WHEN p_payload ? ''stock'' THEN v_stock ELSE stock END
    WHERE product_id=p.id AND is_default=true;';
  begin
    if position('lot3_cents' in v_def) = 0 then
      if position(a3 in v_def) = 0 then raise exception 'product_update : repère introuvable'; end if;
      execute replace(v_def, a3, '      stock=CASE WHEN p_payload ? ''stock'' THEN v_stock ELSE stock END,
      lot3_cents=CASE WHEN p_payload ? ''base_price_cents'' AND lot3_cents>=v_price*3 THEN NULL ELSE lot3_cents END,
      lot12_cents=CASE WHEN p_payload ? ''base_price_cents'' AND lot12_cents>=v_price*12 THEN NULL ELSE lot12_cents END
    WHERE product_id=p.id AND is_default=true;');
    end if;
  end;
end
$migration$;
