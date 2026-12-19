\set ON_ERROR_STOP on
begin;

-- Stable fixture identities.
insert into public.shops(id,owner_id,name,slug,status,is_active,is_demo,is_hidden)
values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Boutique test','sale-format-test','approved',true,false,false);

insert into public.profiles(id,age,is_blocked,first_name,last_name,phone,department)
values
 ('20000000-0000-0000-0000-000000000001',30,false,'Vendeur','Test','37000001','Nord'),
 ('20000000-0000-0000-0000-000000000002',25,false,'Acheteur','Test','37000002','Nord');

insert into public.shop_delivery(shop_id,mode,allows_pickup,fee_cents,dept_fees)
values ('10000000-0000-0000-0000-000000000001','pickup',true,0,'{}'::jsonb);
insert into public.shop_payment(shop_id,moncash,natcash)
values ('10000000-0000-0000-0000-000000000001',true,true);
insert into public.app_settings(key,value) values ('online_pay','on');
insert into public.payment_providers(code,mode,active) values ('tranzak','test',true);

insert into public.products(id,shop_id,category_id,title,description,status,is_demo,cod_ok,ship_mode,base_price_cents)
values
 ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010','Produit test formats','', 'published',false,false,null,100),
 ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000010','Autre produit test','', 'published',false,false,null,100);

insert into public.product_variants(id,product_id,size,color,price_cents,lot3_cents,lot12_cents,stock,position)
values
 ('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Unique','Noir',100,270,1000,10,0),
 ('40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002','Unique','Blanc',200,null,null,5,0);

insert into public.product_sale_formats(id,product_id,shop_id,variant_id,format_kind,label,units_per_sale,price_cents,stock,position)
values
 ('50000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','pack','Paquet de 6',6,500,4,0),
 ('50000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','carton','Carton de 48',48,2400,2,1);

-- A format cannot be attached to a different product's variant.
do $$
begin
  begin
    insert into public.product_sale_formats(product_id,shop_id,variant_id,format_kind,label,units_per_sale,price_cents,stock)
    values ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000002','pack','Invalid cross-product pack',2,250,1);
    raise exception 'TEST FAILURE: cross-product format was accepted';
  exception when others then
    if sqlerrm = 'TEST FAILURE: cross-product format was accepted' then raise; end if;
  end;
end $$;

-- Catalog returns unit and sale-format stock separately, and includes formats in price range.
do $$
declare r record;
begin
  select total_stock,sale_format_stock,min_price_cents,max_price_cents into r
  from public.catalog_products where id='30000000-0000-0000-0000-000000000001';
  if r.total_stock<>10 then raise exception 'Unit stock should remain 10, got %',r.total_stock; end if;
  if r.sale_format_stock<>6 then raise exception 'Sale-format stock should be 6, got %',r.sale_format_stock; end if;
  if r.min_price_cents<>100 or r.max_price_cents<>2400 then
    raise exception 'Catalog price range incorrect: min %, max %',r.min_price_cents,r.max_price_cents;
  end if;
end $$;

-- RLS: anonymous buyers can read active formats of public products.
set local role anon;
do $$
declare n integer;
begin
  select count(*) into n from public.product_sale_formats where product_id='30000000-0000-0000-0000-000000000001';
  if n<>2 then raise exception 'Anonymous public read expected 2 sale formats, got %',n; end if;
end $$;
reset role;

-- RLS: the authenticated shop owner can create/update formats but cannot hard-delete rows.
set local request.jwt.claim.sub='20000000-0000-0000-0000-000000000001';
set local role authenticated;
insert into public.product_sale_formats(product_id,shop_id,variant_id,format_kind,label,units_per_sale,price_cents,stock,position)
values ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','bundle','Ensemble test',2,180,1,2);
update public.product_sale_formats set price_cents=190
where label='Ensemble test';
do $
begin
  begin
    delete from public.product_sale_formats where label='Ensemble test';
    raise exception 'TEST FAILURE: authenticated owner hard-deleted a format';
  exception when insufficient_privilege then
    null;
  end;
end $;
reset role;
do $$
begin
  if not exists(select 1 from public.product_sale_formats where label='Ensemble test' and price_cents=190 and is_active) then
    raise exception 'Owner format insert/update or no-delete RLS policy failed';
  end if;
end $$;

-- Direct clients must not invoke the raw order-creation/restock helpers.
do $$
begin
  if has_function_privilege('anon','public.place_order(uuid,jsonb,uuid,text,text,text,boolean)','EXECUTE') then
    raise exception 'anon can execute internal place_order';
  end if;
  if has_function_privilege('authenticated','public.place_order(uuid,jsonb,uuid,text,text,text,boolean)','EXECUTE') then
    raise exception 'authenticated can execute internal place_order';
  end if;
  if has_function_privilege('authenticated','public._restock(uuid)','EXECUTE') then
    raise exception 'authenticated can execute internal _restock';
  end if;
  if not has_function_privilege('authenticated','public.checkout_place_order_group_v2(jsonb,uuid,text,text,text)','EXECUTE') then
    raise exception 'authenticated cannot execute central checkout RPC';
  end if;
end $$;

-- Central checkout supports multiple offers for the same variant:
-- 2 individual pieces + 2 packs + 1 carton.
set local request.jwt.claim.sub='20000000-0000-0000-0000-000000000002';
do $$
declare
  payload jsonb;
  first_result jsonb;
  second_result jsonb;
  group_id uuid;
  v_order_id uuid;
  unit_stock integer;
  pack_stock integer;
  carton_stock integer;
  item_count integer;
  total bigint;
begin
  payload:=jsonb_build_array(jsonb_build_object(
    'shop_id','10000000-0000-0000-0000-000000000001',
    'pickup',true,
    'items',jsonb_build_array(
      jsonb_build_object('variant_id','40000000-0000-0000-0000-000000000001','qty',2),
      jsonb_build_object('variant_id','40000000-0000-0000-0000-000000000001','sale_format_id','50000000-0000-0000-0000-000000000001','qty',2),
      jsonb_build_object('variant_id','40000000-0000-0000-0000-000000000001','sale_format_id','50000000-0000-0000-0000-000000000002','qty',1)
    )
  ));
  first_result:=public.checkout_place_order_group_v2(payload,null,'natcash','sale-format-test-idempotency-001','tranzak');
  group_id:=(first_result->>'checkout_group_id')::uuid;
  if group_id is null or coalesce((first_result->>'reused')::boolean,true) then
    raise exception 'Checkout did not create a new group: %',first_result;
  end if;
  select c.order_id into v_order_id from public.checkout_group_orders c where checkout_group_id=group_id;
  select stock into unit_stock from public.product_variants where id='40000000-0000-0000-0000-000000000001';
  select stock into pack_stock from public.product_sale_formats where id='50000000-0000-0000-0000-000000000001';
  select stock into carton_stock from public.product_sale_formats where id='50000000-0000-0000-0000-000000000002';
  if unit_stock<>8 or pack_stock<>2 or carton_stock<>1 then
    raise exception 'Wrong stock reservation: unit %, pack %, carton %',unit_stock,pack_stock,carton_stock;
  end if;
  select count(*),sum(line_total_cents) into item_count,total from public.order_items where order_id=v_order_id;
  if item_count<>3 or total<>3600 then
    raise exception 'Wrong order lines/totals: line count %, total %',item_count,total;
  end if;
  if not exists(select 1 from public.order_items where order_id=v_order_id and sale_format_id='50000000-0000-0000-0000-000000000001' and sale_format_label='Paquet de 6' and sale_format_units=6 and qty=2 and line_total_cents=1000) then
    raise exception 'Pack order snapshot missing or incorrect';
  end if;
  if not exists(select 1 from public.order_items where order_id=v_order_id and sale_format_id='50000000-0000-0000-0000-000000000002' and sale_format_label='Carton de 48' and sale_format_units=48 and qty=1 and line_total_cents=2400) then
    raise exception 'Carton order snapshot missing or incorrect';
  end if;

  second_result:=public.checkout_place_order_group_v2(payload,null,'natcash','sale-format-test-idempotency-001','tranzak');
  if (second_result->>'checkout_group_id')::uuid<>group_id or coalesce((second_result->>'reused')::boolean,false) is not true then
    raise exception 'Idempotent retry did not reuse the original checkout: %',second_result;
  end if;
  if (select count(*) from public.orders where buyer_id='20000000-0000-0000-0000-000000000002')<>1 then
    raise exception 'Idempotent retry duplicated the order';
  end if;

  -- The package stock is now two. Trying to reserve three must fail atomically.
  begin
    perform public.checkout_place_order_group_v2(
      jsonb_build_array(jsonb_build_object(
        'shop_id','10000000-0000-0000-0000-000000000001','pickup',true,
        'items',jsonb_build_array(jsonb_build_object('variant_id','40000000-0000-0000-0000-000000000001','sale_format_id','50000000-0000-0000-0000-000000000001','qty',3))
      )),
      null,'natcash','sale-format-insufficient-stock-002','tranzak'
    );
    raise exception 'TEST FAILURE: insufficient format stock was accepted';
  exception when others then
    if sqlerrm = 'TEST FAILURE: insufficient format stock was accepted' then raise; end if;
    if position('Stock insuffisant pour le format' in sqlerrm)=0 then raise; end if;
  end;
  if (select count(*) from public.checkout_groups where buyer_id='20000000-0000-0000-0000-000000000002')<>1 then
    raise exception 'Failed stock reservation was not rolled back';
  end if;

  -- Duplicate identical format rows are rejected; unit + pack + carton are allowed.
  begin
    perform public.checkout_place_order_group_v2(
      jsonb_build_array(jsonb_build_object(
        'shop_id','10000000-0000-0000-0000-000000000001','pickup',true,
        'items',jsonb_build_array(
          jsonb_build_object('variant_id','40000000-0000-0000-0000-000000000001','sale_format_id','50000000-0000-0000-0000-000000000001','qty',1),
          jsonb_build_object('variant_id','40000000-0000-0000-0000-000000000001','sale_format_id','50000000-0000-0000-0000-000000000001','qty',1)
        )
      )),
      null,'natcash','sale-format-duplicate-pair-003','tranzak'
    );
    raise exception 'TEST FAILURE: duplicate format pair was accepted';
  exception when others then
    if sqlerrm = 'TEST FAILURE: duplicate format pair was accepted' then raise; end if;
    if position('Un format de vente apparaît plusieurs fois' in sqlerrm)=0 then raise; end if;
  end;
  if (select count(*) from public.checkout_groups where buyer_id='20000000-0000-0000-0000-000000000002')<>1 then
    raise exception 'Rejected duplicate cart created a checkout group';
  end if;

  -- The private restock helper returns package stock and unit stock separately.
  perform public._restock(v_order_id);
  if (select stock from public.product_variants where id='40000000-0000-0000-0000-000000000001')<>10 then
    raise exception 'Base unit stock was not restored';
  end if;
  if (select stock from public.product_sale_formats where id='50000000-0000-0000-0000-000000000001')<>4 then
    raise exception 'Pack stock was not restored';
  end if;
  if (select stock from public.product_sale_formats where id='50000000-0000-0000-0000-000000000002')<>2 then
    raise exception 'Carton stock was not restored';
  end if;

  -- Legacy unit-only order keeps the existing 3-piece price and stock rules.
  perform public.checkout_place_order_group_v2(
    jsonb_build_array(jsonb_build_object(
      'shop_id','10000000-0000-0000-0000-000000000001','pickup',true,
      'items',jsonb_build_array(jsonb_build_object('variant_id','40000000-0000-0000-0000-000000000001','qty',3))
    )),
    null,'natcash','sale-format-legacy-unit-004','tranzak'
  );
  if (select stock from public.product_variants where id='40000000-0000-0000-0000-000000000001')<>7 then
    raise exception 'Legacy unit stock decrement changed';
  end if;
  if not exists(select 1 from public.order_items where variant_id='40000000-0000-0000-0000-000000000001' and sale_format_id is null and qty=3 and line_total_cents=270) then
    raise exception 'Legacy line_total for 3 units changed';
  end if;
  select o.id into v_order_id
  from public.orders o
  join public.checkout_group_orders c on c.order_id=o.id
  where c.checkout_group_id=(select id from public.checkout_groups where id<>group_id and buyer_id='20000000-0000-0000-0000-000000000002' order by created_at desc limit 1);
  perform public._restock(v_order_id);
  if (select stock from public.product_variants where id='40000000-0000-0000-0000-000000000001')<>10 then
    raise exception 'Legacy unit stock restock changed';
  end if;
end $$;

-- Product/variant deletion preserves order-format snapshots by deactivating formats.
delete from public.product_variants where id='40000000-0000-0000-0000-000000000001';
delete from public.products where id='30000000-0000-0000-0000-000000000001';
do $$
begin
  if exists(select 1 from public.product_sale_formats where id in ('50000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000002') and is_active) then
    raise exception 'Deleted product variant left active sale formats';
  end if;
  if not exists(select 1 from public.order_items where sale_format_id='50000000-0000-0000-0000-000000000001' and sale_format_label='Paquet de 6' and sale_format_units=6) then
    raise exception 'Deleting a product removed the order sale-format snapshot';
  end if;
end $$;

rollback;
