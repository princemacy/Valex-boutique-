\set ON_ERROR_STOP on

INSERT INTO auth.users(id) VALUES
 ('10000000-0000-0000-0000-000000000001'),
 ('10000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000003');

INSERT INTO public.profiles(id,first_name,last_name,phone,department,age,is_blocked) VALUES
 ('10000000-0000-0000-0000-000000000001','Seller','VAlex','11111111','Ouest',30,false),
 ('10000000-0000-0000-0000-000000000002','Buyer','One','22222222','Ouest',25,false),
 ('10000000-0000-0000-0000-000000000003','Buyer','Two','33333333','Ouest',26,false);

INSERT INTO public.shops(id,owner_id,name,department)
VALUES('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Boutique test','Ouest');

INSERT INTO public.categories(id,slug,label,position,measure_profile,is_active)
VALUES('30000000-0000-0000-0000-000000000001','mode','Mode',1,'none',true);

INSERT INTO public.app_settings(key,value) VALUES('online_pay','on');
INSERT INTO public.shop_delivery(shop_id,mode,fee_cents,allows_pickup,dept_fees)
VALUES('20000000-0000-0000-0000-000000000001','separate',100,true,'{}'::jsonb);

-- Seller creates a digital product and uploads its file through the private bucket policy.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
INSERT INTO public.products(id,shop_id,category_id,title,status,product_type,max_per_buyer)
VALUES(
 '40000000-0000-0000-0000-000000000001',
 '20000000-0000-0000-0000-000000000001',
 (SELECT id FROM public.categories WHERE slug='numerique-livres'),
 'Guide numérique de test','draft','digital',1
);
INSERT INTO public.product_variants(id,product_id,price_cents,stock,is_default,position)
VALUES('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',2500,1,true,0);
INSERT INTO public.product_digital_assets(product_id,uploaded_by,storage_path,file_name,mime_type,bytes,position)
VALUES(
 '40000000-0000-0000-0000-000000000001',
 '10000000-0000-0000-0000-000000000001',
 '10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000001.pdf',
 'guide-test.pdf','application/pdf',1024,0
);
SET ROLE authenticated;
INSERT INTO storage.objects(bucket_id,name)
VALUES('digital-deliveries','10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000001.pdf');
RESET ROLE;
UPDATE public.products SET status='published' WHERE id='40000000-0000-0000-0000-000000000001';

-- A digital listing cannot be published without at least one active delivery file.
INSERT INTO public.products(id,shop_id,category_id,title,status,product_type,max_per_buyer)
VALUES(
 '40000000-0000-0000-0000-000000000004',
 '20000000-0000-0000-0000-000000000001',
 (SELECT id FROM public.categories WHERE slug='numerique-livres'),
 'Guide sans fichier','draft','digital',1
);
DO $guard$
DECLARE message text;
BEGIN
  BEGIN
    UPDATE public.products SET status='published' WHERE id='40000000-0000-0000-0000-000000000004';
    RAISE EXCEPTION 'Le garde-fou a laissé publier un produit numérique sans fichier.';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message = MESSAGE_TEXT;
    IF message NOT LIKE 'Ajoutez au moins un fichier numérique%' THEN RAISE; END IF;
  END;
END
$guard$;

-- Service listings need metadata and remain outside the merchandise checkout.
INSERT INTO public.products(id,shop_id,category_id,title,status,product_type,service_duration_minutes,service_delivery_mode,service_requires_appointment)
VALUES(
 '40000000-0000-0000-0000-000000000002',
 '20000000-0000-0000-0000-000000000001',
 (SELECT id FROM public.categories WHERE slug='services-conseil'),
 'Consultation de test','published','service',60,'online',true
);
INSERT INTO public.product_variants(id,product_id,price_cents,stock,is_default,position)
VALUES('50000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002',5000,1,true,0);

-- Physical listing keeps its stock and delivery rules.
INSERT INTO public.products(id,shop_id,category_id,title,status,cod_ok,ship_mode)
VALUES(
 '40000000-0000-0000-0000-000000000003',
 '20000000-0000-0000-0000-000000000001',
 (SELECT id FROM public.categories WHERE slug='mode'),
 'T-shirt physique de test','published',true,NULL
);
INSERT INTO public.product_variants(id,product_id,price_cents,stock,is_default,position)
VALUES('50000000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000003',1000,4,true,0);
INSERT INTO public.addresses(id,user_id,full_name,phone,department,city,landmark)
VALUES('70000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003','Buyer Two','33333333','Ouest','Port-au-Prince','CI Test');

-- A mixed order ships the physical line only and never decrements digital stock.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
DO $mixed$
DECLARE order_id uuid;
BEGIN
  SELECT p.order_id INTO order_id
  FROM public.place_order(
    '20000000-0000-0000-0000-000000000001',
    jsonb_build_array(
      jsonb_build_object('variant_id','50000000-0000-0000-0000-000000000001','qty',1),
      jsonb_build_object('variant_id','50000000-0000-0000-0000-000000000003','qty',1)
    ),
    '70000000-0000-0000-0000-000000000001',
    'online',NULL,'mixed test',false
  ) p;
  IF NOT EXISTS(
    SELECT 1 FROM public.orders
    WHERE id=order_id AND shipping_cents=100 AND delivery_mode='delivery'
  ) THEN RAISE EXCEPTION 'Le panier mixte n''a pas conservé uniquement la livraison physique.'; END IF;
  IF (SELECT stock FROM public.product_variants WHERE id='50000000-0000-0000-0000-000000000003')<>3 THEN
    RAISE EXCEPTION 'Le stock physique n''a pas été décrémenté.';
  END IF;
  IF (SELECT stock FROM public.product_variants WHERE id='50000000-0000-0000-0000-000000000001')<>1 THEN
    RAISE EXCEPTION 'Le stock du produit numérique a été décrémenté.';
  END IF;
END
$mixed$;

-- A service is rejected by the server even if a client bypasses its contact-only UI.
DO $service$
DECLARE message text;
BEGIN
  BEGIN
    PERFORM * FROM public.place_order(
      '20000000-0000-0000-0000-000000000001',
      jsonb_build_array(jsonb_build_object('variant_id','50000000-0000-0000-0000-000000000002','qty',1)),
      NULL,'online',NULL,'service test',false
    );
    RAISE EXCEPTION 'Le serveur a accepté une prestation dans le panier marchand.';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message = MESSAGE_TEXT;
    IF message NOT LIKE 'Les services se réservent directement%' THEN RAISE; END IF;
  END;
END
$service$;

-- The buyer with the mixed order cannot download the digital file before payment.
SET ROLE authenticated;
DO $unpaid$
DECLARE assets_count integer; objects_count integer;
BEGIN
  SELECT count(*) INTO assets_count FROM public.product_digital_assets WHERE product_id='40000000-0000-0000-0000-000000000001';
  SELECT count(*) INTO objects_count FROM storage.objects WHERE bucket_id='digital-deliveries';
  IF assets_count<>0 OR objects_count<>0 THEN
    RAISE EXCEPTION 'Un acheteur non payé peut lire les fichiers numériques.';
  END IF;
END
$unpaid$;
RESET ROLE;

-- The same file is available after server-confirmed payment, and the server enforces max_per_buyer.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
DO $digital$
DECLARE order_id uuid; message text;
BEGIN
  SELECT p.order_id INTO order_id
  FROM public.place_order(
    '20000000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object('variant_id','50000000-0000-0000-0000-000000000001','qty',1)),
    NULL,'online',NULL,'digital only test',false
  ) p;
  UPDATE public.orders SET payment_status='received' WHERE id=order_id;
  IF NOT EXISTS(
    SELECT 1 FROM public.orders
    WHERE id=order_id AND status='delivered' AND fulfillment_state='confirmed_received'
  ) THEN RAISE EXCEPTION 'La commande numérique n''a pas été livrée après paiement confirmé.'; END IF;

  BEGIN
    PERFORM * FROM public.place_order(
      '20000000-0000-0000-0000-000000000001',
      jsonb_build_array(jsonb_build_object('variant_id','50000000-0000-0000-0000-000000000001','qty',1)),
      NULL,'online',NULL,'duplicate digital test',false
    );
    RAISE EXCEPTION 'La limite par acheteur a été contournée côté serveur.';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message = MESSAGE_TEXT;
    IF message NOT LIKE 'La limite de 1 exemplaire%' THEN RAISE; END IF;
  END;
END
$digital$;

SET ROLE authenticated;
DO $paid$
DECLARE assets_count integer; objects_count integer;
BEGIN
  SELECT count(*) INTO assets_count FROM public.product_digital_assets WHERE product_id='40000000-0000-0000-0000-000000000001';
  SELECT count(*) INTO objects_count FROM storage.objects WHERE bucket_id='digital-deliveries';
  IF assets_count<>1 OR objects_count<>1 THEN
    RAISE EXCEPTION 'Un acheteur payé ne peut pas lire les fichiers numériques.';
  END IF;
END
$paid$;
RESET ROLE;

-- A refund immediately revokes read access to the current digital delivery.
UPDATE public.orders
SET fulfillment_state='refunded',updated_at=now()
WHERE buyer_id='10000000-0000-0000-0000-000000000002'
  AND payment_status='received';

SET ROLE authenticated;
DO $refunded$
DECLARE assets_count integer; objects_count integer;
BEGIN
  SELECT count(*) INTO assets_count FROM public.product_digital_assets WHERE product_id='40000000-0000-0000-0000-000000000001';
  SELECT count(*) INTO objects_count FROM storage.objects WHERE bucket_id='digital-deliveries';
  IF assets_count<>0 OR objects_count<>0 THEN
    RAISE EXCEPTION 'Un remboursement n''a pas révoqué les téléchargements.';
  END IF;
END
$refunded$;
RESET ROLE;

SELECT 'Adaptive product catalog migration: PostgreSQL runtime smoke checks passed.' AS result;
