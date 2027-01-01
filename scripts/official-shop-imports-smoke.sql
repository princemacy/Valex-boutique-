-- Essais de 20261231235000_official_shop_imports.sql : chaque bloc échoue bruyamment si la règle n'est pas respectée.
\set ON_ERROR_STOP on
CREATE FUNCTION pg_temp.refuse(q text,motif text) RETURNS void LANGUAGE plpgsql AS $$
begin
  begin execute q; exception when others then
    if sqlerrm !~* motif then raise exception 'Mauvais refus: % (%)',sqlerrm,q; end if; return; end;
  raise exception 'Aurait dû être refusé: %',q;
end $$;
INSERT INTO public.profiles(id) VALUES('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
INSERT INTO public.shops(id,owner_id,name) VALUES('00000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-000000000001','VAlex'),
 ('00000000-0000-4000-8000-0000000000a2','00000000-0000-4000-8000-000000000002','Autre');
INSERT INTO private.product_api_keys(id,owner_id,scopes) VALUES
 ('00000000-0000-4000-8000-0000000000b1','00000000-0000-4000-8000-000000000001',ARRAY['products:update']),
 ('00000000-0000-4000-8000-0000000000b2','00000000-0000-4000-8000-000000000002',ARRAY['products:update']),
 ('00000000-0000-4000-8000-0000000000b3','00000000-0000-4000-8000-000000000001',ARRAY['products:create']);

-- Grille par département : un vendeur connecté peut l'enregistrer, les valeurs fausses sont refusées.
SET ROLE authenticated;
INSERT INTO public.shop_delivery(shop_id,fee_cents,delay_label,dept_fees) VALUES('00000000-0000-4000-8000-0000000000a1',15000,'1 à 3 semaines','{"Ouest":50000,"Grand''Anse":60000,"Nord-Est":20000}');
RESET ROLE;
SELECT pg_temp.refuse($q$UPDATE public.shop_delivery SET dept_fees='{"Miami":100}'$q$,'department_fees_valid');
SELECT pg_temp.refuse($q$UPDATE public.shop_delivery SET dept_fees='{"Ouest":-5}'$q$,'department_fees_valid');
SELECT pg_temp.refuse($q$UPDATE public.shop_delivery SET dept_fees='{"Ouest":"500"}'$q$,'department_fees_valid');
SELECT pg_temp.refuse($q$UPDATE public.shop_delivery SET dept_fees='[]'$q$,'department_fees_valid');

-- Plafond de 20 % : libre avec une grille par département, maintenu pour un tarif unique.
INSERT INTO public.products(id,shop_id,title,status,base_price_cents,public_code) VALUES
 ('00000000-0000-4000-8000-0000000000c1','00000000-0000-4000-8000-0000000000a1','Perruque 28 pouces','published',1900000,'1000000001'),
 ('00000000-0000-4000-8000-0000000000c2','00000000-0000-4000-8000-0000000000a1','Petit article','published',200000,'1000000002'),
 ('00000000-0000-4000-8000-0000000000c3','00000000-0000-4000-8000-0000000000a2','Article ailleurs','published',200000,'1000000003');
SELECT public.assert_product_shipping_fee_cap('00000000-0000-4000-8000-0000000000c2');
INSERT INTO public.shop_delivery(shop_id) VALUES('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.refuse($q$UPDATE public.shop_delivery SET fee_cents=40001 WHERE shop_id='00000000-0000-4000-8000-0000000000a2'$q$,'20%');
SELECT pg_temp.refuse($q$UPDATE public.shop_delivery SET dept_fees='{}',fee_cents=50000 WHERE shop_id='00000000-0000-4000-8000-0000000000a1'$q$,'20%');
INSERT INTO public.orders(number,shop_id,subtotal_cents,shipping_cents) VALUES('G-1','00000000-0000-4000-8000-0000000000a1',200000,60000);
SELECT pg_temp.refuse($q$INSERT INTO public.orders(number,shop_id,subtotal_cents,shipping_cents) VALUES('G-2','00000000-0000-4000-8000-0000000000a1',200000,60001)$q$,'20%');
SELECT pg_temp.refuse($q$INSERT INTO public.orders(number,shop_id,subtotal_cents,shipping_cents) VALUES('G-3','00000000-0000-4000-8000-0000000000a2',200000,40001)$q$,'20%');
DELETE FROM public.orders;

-- Plusieurs baisses : permises, et jamais de fausse promotion.
UPDATE public.products SET base_price_cents=190000 WHERE public_code='1000000003';
UPDATE public.products SET base_price_cents=180000 WHERE public_code='1000000003';
DO $$ begin if (select compare_at_cents is not null or price_drop_count<>2 from public.products where public_code='1000000003') then raise exception 'Fausse promotion'; end if; end $$;
ALTER TABLE public.products DISABLE TRIGGER guard_product;
UPDATE public.products SET price_set_at=now()-interval '8 days' WHERE public_code='1000000003';
ALTER TABLE public.products ENABLE TRIGGER guard_product;
UPDATE public.products SET base_price_cents=170000 WHERE public_code='1000000003';
UPDATE public.products SET base_price_cents=160000 WHERE public_code='1000000003';
DO $$ begin if (select compare_at_cents from public.products where public_code='1000000003') is distinct from 180000 then raise exception 'Vraie promotion perdue'; end if; end $$;
UPDATE public.products SET base_price_cents=175000 WHERE public_code='1000000003';
DO $$ begin if (select compare_at_cents from public.products where public_code='1000000003') is not null then raise exception 'Promotion après une hausse'; end if; end $$;
DELETE FROM public.products WHERE public_code IN('1000000002','1000000003');

-- Chrono : 21 jours pour VAlex, 48 h ailleurs, 72 h si rendez-vous.
INSERT INTO public.orders(id,number,shop_id) VALUES('00000000-0000-4000-8000-0000000000d1','VX-1','00000000-0000-4000-8000-0000000000a1'),
 ('00000000-0000-4000-8000-0000000000d2','VX-2','00000000-0000-4000-8000-0000000000a2'),('00000000-0000-4000-8000-0000000000d3','VX-3','00000000-0000-4000-8000-0000000000a2');
SET ROLE service_role; RESET ROLE;
UPDATE public.orders SET seller_decision='accepted' WHERE number IN('VX-1','VX-2');
UPDATE public.shop_delivery SET delay_label='Sur rendez-vous' WHERE shop_id='00000000-0000-4000-8000-0000000000a2';
UPDATE public.orders SET seller_decision='accepted' WHERE number='VX-3';
DO $$ begin
  if (select array_agg(round(extract(epoch from due_by-now())/3600)::int order by number) from public.orders)<>array[504,48,72] then raise exception 'Chrono faux'; end if; end $$;

-- Origine privée : propriétaire + droit obligatoires.
SELECT pg_temp.refuse($q$SELECT public.valex_product_api_source_set('00000000-0000-4000-8000-0000000000b2','00000000-0000-4000-8000-0000000000c1','{}')$q$,'propriétaire');
SELECT pg_temp.refuse($q$SELECT public.valex_product_api_source_set('00000000-0000-4000-8000-0000000000b3','00000000-0000-4000-8000-0000000000c1','{}')$q$,'propriétaire');
SELECT pg_temp.refuse($q$SELECT public.valex_product_api_source_set('00000000-0000-4000-8000-0000000000b1','00000000-0000-4000-8000-0000000000c1','{"source_url":"http://x.test","purchase_price_usd_cents":9000,"weight_grams":300}')$q$,'check');
SELECT pg_temp.refuse($q$SELECT public.valex_product_api_source_set('00000000-0000-4000-8000-0000000000b1','00000000-0000-4000-8000-0000000000c1','{"source_url":"https://x.test/1","purchase_price_usd_cents":9000}')$q$,'weight_grams');
SELECT public.valex_product_api_source_set('00000000-0000-4000-8000-0000000000b1','00000000-0000-4000-8000-0000000000c1',
 '{"source_url":"https://exemple.test/perruque","source_seller":"Vendeur","source_variant":"28 pouces","purchase_price_usd_cents":9050,"other_costs_usd_cents":1600,"weight_grams":300}');
SELECT pg_temp.refuse($q$SET LOCAL ROLE authenticated; SELECT * FROM private.product_sources$q$,'permission denied');
SELECT pg_temp.refuse($q$SELECT public.valex_product_api_source_list('00000000-0000-4000-8000-0000000000b2','00000000-0000-4000-8000-0000000000a1')$q$,'propriétaire');

-- Commande payée : un seul rappel, avec lien, variante, quantité et coût.
INSERT INTO public.order_items VALUES('00000000-0000-4000-8000-0000000000d1','00000000-0000-4000-8000-0000000000c1','Perruque 28 pouces',null,2);
UPDATE public.orders SET payment_status='received'; UPDATE public.orders SET payment_status='received';
DO $$ declare n record; l jsonb; begin
  if (select count(*) from public.notifications)<>1 then raise exception 'Rappels: %',(select count(*) from public.notifications); end if;
  select * into n from public.notifications;
  if n.user_id<>'00000000-0000-4000-8000-000000000001' or n.body !~ '2 × Perruque 28 pouces \(28 pouces\) : 90\.50 \$' or n.body !~ 'https://exemple\.test/perruque' then raise exception 'Rappel faux: %',n.body; end if;
  l:=public.valex_product_api_source_list('00000000-0000-4000-8000-0000000000b1','00000000-0000-4000-8000-0000000000a1');
  if (l->>'total_count')::int<>1 or (l#>>'{data,0,sold}')::int<>2 then raise exception 'Liste fausse: %',l; end if;
end $$;

-- Masquer : réservé au propriétaire, sans suppression.
SELECT pg_temp.refuse($q$SELECT public.valex_product_api_product_hide('00000000-0000-4000-8000-0000000000b2','00000000-0000-4000-8000-0000000000c1')$q$,'propriétaire');
SELECT public.valex_product_api_product_hide('00000000-0000-4000-8000-0000000000b1','00000000-0000-4000-8000-0000000000c1');
DO $$ begin if (select status from public.products where public_code='1000000001') is distinct from 'draft' then raise exception 'Non masqué'; end if; end $$;
ALTER TABLE public.products DISABLE TRIGGER guard_product;
UPDATE public.products SET status='suspended';
ALTER TABLE public.products ENABLE TRIGGER guard_product;
SELECT pg_temp.refuse($q$SELECT public.valex_product_api_product_hide('00000000-0000-4000-8000-0000000000b1','00000000-0000-4000-8000-0000000000c1')$q$,'suspendu');

-- Consentement : la modification n'est accordée que si la case est cochée ; l'ancien appel marche encore.
INSERT INTO auth.oauth_clients VALUES('00000000-0000-4000-8000-0000000000e1','Essai','public','dynamic','none',null,'https://x.test/cb',null);
INSERT INTO auth.oauth_authorizations VALUES(gen_random_uuid(),'autorisation-essai','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-0000000000e1','approved','code','https://valexboutique.store/api/product/mcp','email',now()+interval '1 hour');
DO $$ declare a jsonb; b jsonb; begin
  a:=public.valex_product_api_oauth_connection_activate(p_owner_id=>'00000000-0000-4000-8000-000000000001',p_authorization_id=>'autorisation-essai',p_key_hash=>repeat('a',64),p_allow_create=>true,p_allow_publish=>true);
  b:=public.valex_product_api_oauth_connection_activate(p_owner_id=>'00000000-0000-4000-8000-000000000001',p_authorization_id=>'autorisation-essai',p_key_hash=>repeat('b',64),p_allow_create=>true,p_allow_publish=>true,p_allow_update=>true);
  if a->'scopes' ? 'products:update' or not b->'scopes' ? 'products:update' then raise exception 'Droits faux: % %',a,b; end if; end $$;
SELECT 'ESSAIS RÉUSSIS' AS resultat;
