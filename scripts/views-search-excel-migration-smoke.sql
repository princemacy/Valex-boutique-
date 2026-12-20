\set ON_ERROR_STOP on

INSERT INTO public.products (
  id,status,base_price_cents,min_price_cents,compare_at_cents,published_at,title,
  description,shop_name,category_label,category_slug,rayon_slug,shop_city,audience,
  total_stock,shop_verified,video_path,rating_avg,rating_count,sold_count
) VALUES
(
  '11111111-1111-4111-8111-111111111111','published',1000,1000,1500,now(),
  'Robe noire','Robe élégante','Boutique A','Robes','robes','mode','Cap-Haïtien',
  'femme',8,true,'robe-noire.mp4',4.8,18,5
),
(
  '22222222-2222-4222-8222-222222222222','published',2500,2500,2700,now()-interval '1 day',
  'Robe rouge','Robe classique','Boutique B','Robes','robes','mode','Port-au-Prince',
  'femme',0,false,NULL,3.9,7,20
),
(
  '33333333-3333-4333-8333-333333333333','draft',500,500,NULL,now(),
  'Produit non publié','Invisible','Boutique C','Robes','robes','mode','Cap-Haïtien',
  'femme',3,true,NULL,5,1,0
);

INSERT INTO public.video_posts(id,moderation_status)
VALUES ('44444444-4444-4444-8444-444444444444','published');

INSERT INTO public.product_variants(id,product_id,price_cents,lot3_cents,lot12_cents,stock)
VALUES
('55555555-5555-4555-8555-555555555555','11111111-1111-4111-8111-111111111111',1000,2700,9000,8),
('66666666-6666-4666-8666-666666666666','22222222-2222-4222-8222-222222222222',2500,NULL,NULL,0);

SET request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

DO $$
DECLARE
  v boolean;
  n bigint;
  first_id uuid;
  user_id uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  conversation_id uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
BEGIN
  v := public.count_content_view('product','11111111-1111-4111-8111-111111111111',NULL);
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'first product view was not counted'; END IF;
  v := public.count_content_view('product','11111111-1111-4111-8111-111111111111',NULL);
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'same-user product view was not deduplicated'; END IF;
  SELECT views INTO n FROM public.products WHERE id='11111111-1111-4111-8111-111111111111';
  IF n <> 1 THEN RAISE EXCEPTION 'expected exactly one product view, got %',n; END IF;
  SELECT pvd.n INTO n FROM public.product_view_days AS pvd WHERE pvd.product_id='11111111-1111-4111-8111-111111111111';
  IF n <> 1 THEN RAISE EXCEPTION 'daily product view aggregate was not updated'; END IF;

  v := public.count_content_view('video','44444444-4444-4444-8444-444444444444',NULL);
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'published video view was not counted'; END IF;
  SELECT views INTO n FROM public.video_posts WHERE id='44444444-4444-4444-8444-444444444444';
  IF n <> 1 THEN RAISE EXCEPTION 'expected exactly one video view, got %',n; END IF;

  v := public.count_content_view('product','33333333-3333-4333-8333-333333333333',NULL);
  IF v IS DISTINCT FROM false THEN RAISE EXCEPTION 'unpublished product must not be counted'; END IF;

  SELECT id INTO first_id FROM public.catalog_search(p_sort=>'best_selling') LIMIT 1;
  IF first_id <> '22222222-2222-4222-8222-222222222222' THEN RAISE EXCEPTION 'best-selling sort is incorrect'; END IF;
  SELECT id INTO first_id FROM public.catalog_search(p_sort=>'price_asc') LIMIT 1;
  IF first_id <> '11111111-1111-4111-8111-111111111111' THEN RAISE EXCEPTION 'price ascending sort is incorrect'; END IF;
  SELECT id INTO first_id FROM public.catalog_search(p_sort=>'most_viewed') LIMIT 1;
  IF first_id <> '11111111-1111-4111-8111-111111111111' THEN RAISE EXCEPTION 'most viewed sort is incorrect'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.catalog_search(p_promo=>true) WHERE id='11111111-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'promotion filter did not return discounted product';
  END IF;
  IF EXISTS (SELECT 1 FROM public.catalog_search(p_stock=>true) WHERE id='22222222-2222-4222-8222-222222222222') THEN
    RAISE EXCEPTION 'stock filter returned an out-of-stock product';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.catalog_search(p_bundle_offer=>true) WHERE id='11111111-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'lot discount filter missed a discounted variant';
  END IF;
  IF EXISTS (SELECT 1 FROM public.catalog_search(p_bundle_offer=>true) WHERE id='22222222-2222-4222-8222-222222222222') THEN
    RAISE EXCEPTION 'lot discount filter returned a product without a lot discount';
  END IF;

  INSERT INTO public.messages (
    conversation_id,sender_id,body,attachment_path,attachment_mime,attachment_size_bytes,attachment_filename
  ) VALUES (
    conversation_id,user_id,'Fichier Excel : commandes.xlsx',
    user_id::text||'/'||conversation_id::text||'/cccccccc-cccc-4ccc-8ccc-cccccccccccc.xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',1234,'commandes.xlsx'
  );
  IF NOT EXISTS (SELECT 1 FROM public.messages WHERE attachment_filename='commandes.xlsx') THEN
    RAISE EXCEPTION 'Excel attachment metadata was not stored';
  END IF;
END
$$;

SET ROLE authenticated;
SELECT
  auth.uid() AS authenticated_user,
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc.xlsx'
    ~* ('^' || auth.uid()::text ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|webm|ogg|m4a|mp3|wav|aac|xlsx|xls|csv)
VALUES (
  'message-attachments',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc.xlsx'
);
RESET ROLE;

DO $$
DECLARE allowed text[];
BEGIN
  SELECT allowed_mime_types INTO allowed FROM storage.buckets WHERE id='message-attachments';
  IF NOT (allowed @> ARRAY['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']::text[]) THEN
    RAISE EXCEPTION 'XLSX MIME type is not allowed by the private bucket';
  END IF;
END
$$;

SELECT
  (SELECT views FROM public.products WHERE id='11111111-1111-4111-8111-111111111111') AS product_views,
  (SELECT views FROM public.video_posts WHERE id='44444444-4444-4444-8444-444444444444') AS video_views,
  (SELECT count(*) FROM public.messages WHERE attachment_filename='commandes.xlsx') AS excel_messages,
  (SELECT count(*) FROM storage.objects WHERE bucket_id='message-attachments') AS authorized_private_uploads;
)) AS path_matches,
  public.in_conversation('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') AS conversation_allowed,
  'message-attachments' = 'message-attachments' AS bucket_matches;
INSERT INTO storage.objects(bucket_id,name)
VALUES (
  'message-attachments',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc.xlsx'
);
RESET ROLE;

DO $$
DECLARE allowed text[];
BEGIN
  SELECT allowed_mime_types INTO allowed FROM storage.buckets WHERE id='message-attachments';
  IF NOT (allowed @> ARRAY['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']::text[]) THEN
    RAISE EXCEPTION 'XLSX MIME type is not allowed by the private bucket';
  END IF;
END
$$;

SELECT
  (SELECT views FROM public.products WHERE id='11111111-1111-4111-8111-111111111111') AS product_views,
  (SELECT views FROM public.video_posts WHERE id='44444444-4444-4444-8444-444444444444') AS video_views,
  (SELECT count(*) FROM public.messages WHERE attachment_filename='commandes.xlsx') AS excel_messages,
  (SELECT count(*) FROM storage.objects WHERE bucket_id='message-attachments') AS authorized_private_uploads;
