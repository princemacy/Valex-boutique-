create extension if not exists pgcrypto;
do $$ begin
  create role anon nologin;
exception when duplicate_object then null; end $$;
do $$ begin
  create role authenticated nologin;
exception when duplicate_object then null; end $$;
create schema if not exists auth;
create schema if not exists private;
grant usage on schema public, auth, private to anon, authenticated;

create type public.product_status as enum ('draft','published','archived');
create type public.shop_status as enum ('pending','approved','suspended');

create table public.shops(
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null,
  slug text not null unique,
  logo_url text,
  city text,
  department text,
  whatsapp text,
  phone text,
  is_founder boolean not null default false,
  is_verified boolean not null default false,
  is_active boolean not null default true,
  is_hidden boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  status public.shop_status not null default 'approved'
);

create table public.categories(
  id uuid primary key default gen_random_uuid(),
  slug text,
  label text,
  parent_id uuid references public.categories(id)
);

create table public.products(
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  category_id uuid references public.categories(id),
  title text not null,
  description text,
  condition text,
  status public.product_status not null default 'draft',
  is_demo boolean not null default false,
  cod_ok boolean not null default false,
  ship_mode text,
  ship_fee_cents bigint,
  base_price_cents bigint not null default 0,
  compare_at_cents bigint,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  video_path text,
  views bigint not null default 0,
  audience text,
  occasions text[],
  age_group text,
  kid_gender text,
  plus_size boolean,
  piece_mode text,
  included_pieces integer,
  delivery_scope text,
  delivery_departments text[]
);

create table public.product_variants(
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  size text,
  color text,
  color_hex text,
  price_cents bigint not null,
  lot3_cents bigint,
  lot12_cents bigint,
  stock integer not null default 0,
  position integer not null default 0,
  measures jsonb not null default '{}'::jsonb,
  is_default boolean not null default false
);

create table public.product_images(
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete set null,
  storage_path text,
  color text,
  is_primary boolean not null default false,
  position integer not null default 0
);

create table public.media_assets(
  bucket text,
  storage_path text,
  status text
);
create table public.reviews(
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id),
  rating integer,
  moderation_status text
);

create table public.profiles(
  id uuid primary key,
  age integer,
  is_blocked boolean not null default false,
  first_name text,
  last_name text,
  phone text,
  department text
);
create table public.addresses(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  full_name text,
  phone text,
  department text,
  city text,
  landmark text
);
create table public.shop_delivery(
  shop_id uuid primary key references public.shops(id),
  mode text not null default 'separate',
  allows_pickup boolean not null default true,
  fee_cents bigint not null default 0,
  dept_fees jsonb not null default '{}'::jsonb
);
create table public.shop_payment(
  shop_id uuid primary key references public.shops(id),
  moncash boolean not null default true,
  natcash boolean not null default true
);
create table public.app_settings(key text primary key,value text);
create table public.payment_providers(code text primary key,mode text,active boolean);
create sequence public.order_number_seq;
create table public.orders(
  id uuid primary key default gen_random_uuid(),
  number text not null default ('VX-'||nextval('public.order_number_seq')::text),
  buyer_id uuid not null,
  shop_id uuid not null references public.shops(id),
  payment_method text,
  payment_ref text,
  payment_status text,
  status text not null default 'pending',
  subtotal_cents bigint not null default 0,
  shipping_cents bigint not null default 0,
  total_cents bigint not null default 0,
  delivery_mode text,
  delivered_by text,
  delivery_fee_cents bigint,
  ship_name text,
  ship_phone text,
  ship_department text,
  ship_city text,
  ship_landmark text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.order_items(
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  title text,
  variant_label text,
  image_path text,
  unit_price_cents bigint,
  qty integer not null,
  line_total_cents bigint not null
);
create table public.order_events(
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete cascade,
  status text,
  actor_id uuid,
  note text,
  created_at timestamptz not null default now()
);
create table public.checkout_groups(
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null,
  provider text not null,
  method text not null,
  currency text not null,
  amount_cents bigint not null,
  idempotency_key text not null,
  status text not null,
  environment text not null,
  expires_at timestamptz not null default now()+interval '15 minutes',
  metadata jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique(buyer_id,idempotency_key)
);
create table public.checkout_group_orders(
  checkout_group_id uuid not null references public.checkout_groups(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  amount_cents bigint not null,
  primary key(checkout_group_id,order_id),
  unique(order_id)
);

create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;

create or replace function public.shop_is_public(p_shop uuid)
returns boolean language sql stable security definer
set search_path=public,pg_temp
as $$ select exists(select 1 from public.shops s where s.id=p_shop and s.is_active and not s.is_hidden and not s.is_demo and s.status='approved') $$;

create or replace function public.owns_shop(p_shop uuid)
returns boolean language sql stable security definer
set search_path=public,pg_temp
as $$ select exists(select 1 from public.shops s where s.id=p_shop and s.owner_id=auth.uid()) $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path=public,pg_temp
as $$ select false $$;

create or replace function private.influencer_shop_has_permission(p_shop uuid,p_permission text)
returns boolean language sql stable security definer
set search_path=public,private,pg_temp
as $$ select false $$;

create or replace function public.product_visible(p_product uuid)
returns boolean language sql stable security definer
set search_path=public,pg_temp
as $$ select exists(select 1 from public.products p join public.shops s on s.id=p.shop_id where p.id=p_product and p.status='published' and s.is_active and s.status='approved' and not s.is_hidden and not s.is_demo) $$;

create or replace function public.line_total(p_unit bigint,p_l3 bigint,p_l12 bigint,p_q integer)
returns bigint language plpgsql immutable
as $$
declare r integer:=p_q; t bigint:=0;
begin
 if p_l12 is not null and p_l12>0 then t:=t+(r/12)*p_l12; r:=r%12; end if;
 if p_l3 is not null and p_l3>0 then t:=t+(r/3)*p_l3; r:=r%3; end if;
 return t+r*p_unit;
end
$$;

create or replace function private.take_limit(p_key text,p_count integer,p_window interval)
returns void language plpgsql
as $$ begin return; end $$;

create or replace function public.catalog_media_path_is_public(p_path text)
returns boolean language sql stable
as $$ select p_path is not null $$;

create or replace function public.product_sold(p_product uuid)
returns bigint language sql stable
as $$ select 0::bigint $$;

create or replace function public.order_use_relay(p_order uuid,p_relay uuid)
returns bigint language sql
as $$ select 0::bigint $$;

create or replace function public.checkout_group_create_v2(
  p_order_ids uuid[],p_method text,p_idempotency_key text,p_provider text
)
returns table(checkout_group_id uuid,amount_cents bigint,status text,expires_at timestamptz)
language plpgsql security definer
set search_path=public,pg_temp
as $$
declare gid uuid; total bigint;
begin
 select coalesce(sum(o.total_cents),0) into total from public.orders o where o.id=any(p_order_ids);
 insert into public.checkout_groups(buyer_id,provider,method,currency,amount_cents,idempotency_key,status,environment)
 values(auth.uid(),p_provider,p_method,'HTG',total,p_idempotency_key,'created',(select mode from public.payment_providers where code=p_provider))
 returning id into gid;
 insert into public.checkout_group_orders(checkout_group_id,order_id,amount_cents)
 select gid,o.id,o.total_cents from public.orders o where o.id=any(p_order_ids);
 return query select g.id,g.amount_cents,g.status,g.expires_at from public.checkout_groups g where g.id=gid;
end $$;

grant execute on function auth.uid() to anon,authenticated;
grant execute on function public.product_visible(uuid) to anon,authenticated;
grant execute on function public.owns_shop(uuid) to authenticated;
grant execute on function public.is_admin() to anon,authenticated;
grant execute on function private.influencer_shop_has_permission(uuid,text) to authenticated;
grant execute on function public.shop_is_public(uuid) to anon,authenticated;
grant execute on function public.line_total(bigint,bigint,bigint,integer) to authenticated;
grant execute on function public.checkout_group_create_v2(uuid[],text,text,text) to authenticated;

create view public.catalog_products as
SELECT p.id,
    p.title,
    p.description,
    p.condition,
    p.base_price_cents,
    p.compare_at_cents,
    p.published_at,
    p.created_at,
    p.is_demo,
    p.video_path,
    p.views,
    p.shop_id,
    ( SELECT min(v.price_cents) AS min
           FROM product_variants v
          WHERE v.product_id = p.id AND v.stock > 0) AS min_price_cents,
    ( SELECT COALESCE(sum(v.stock), 0::bigint) AS "coalesce"
           FROM product_variants v
          WHERE v.product_id = p.id) AS total_stock,
    ( SELECT i.storage_path
           FROM product_images i
          WHERE i.product_id = p.id AND catalog_media_path_is_public(i.storage_path)
          ORDER BY i.is_primary DESC, i."position"
         LIMIT 1) AS cover_path,
    ( SELECT array_agg(i.storage_path ORDER BY i.is_primary DESC, i."position") AS array_agg
           FROM product_images i
          WHERE i.product_id = p.id AND catalog_media_path_is_public(i.storage_path)) AS image_paths,
    s.name AS shop_name,
    s.slug AS shop_slug,
        CASE
            WHEN catalog_media_path_is_public(s.logo_url) THEN s.logo_url
            ELSE NULL::text
        END AS shop_logo,
    s.city AS shop_city,
    s.department AS shop_department,
    s.whatsapp AS shop_whatsapp,
    s.phone AS shop_phone,
    s.is_founder AS shop_founder,
    c.slug AS category_slug,
    c.label AS category_label,
    r.slug AS rayon_slug,
    r.label AS rayon_label,
    p.audience,
    s.created_at AS shop_since,
    product_sold(p.id) AS sold_count,
    ( SELECT round(avg(rv.rating), 1) AS round
           FROM reviews rv
          WHERE rv.product_id = p.id AND rv.moderation_status = 'published'::text) AS rating_avg,
    ( SELECT count(*) AS count
           FROM reviews rv
          WHERE rv.product_id = p.id AND rv.moderation_status = 'published'::text) AS rating_count,
    ( SELECT round(100.0 * count(*) FILTER (WHERE rv.rating = 5)::numeric / NULLIF(count(*), 0)::numeric) AS round
           FROM reviews rv
          WHERE rv.product_id = p.id AND rv.moderation_status = 'published'::text) AS five_star_pct,
    ( SELECT count(DISTINCT v.color) AS count
           FROM product_variants v
          WHERE v.product_id = p.id AND v.color IS NOT NULL AND v.color <> ''::text) AS colors_count,
    s.is_verified AS shop_verified,
    p.occasions,
    p.age_group,
    p.kid_gender,
    p.plus_size,
    ( SELECT array_agg(x.hex) AS array_agg
           FROM ( SELECT DISTINCT ON ((COALESCE(v.color_hex, v.color))) COALESCE(v.color_hex, ''::text) AS hex,
                    v."position"
                   FROM product_variants v
                  WHERE v.product_id = p.id AND v.color_hex IS NOT NULL
                  ORDER BY (COALESCE(v.color_hex, v.color)), v."position") x) AS color_hexes,
    ( SELECT max(v.price_cents) AS max
           FROM product_variants v
          WHERE v.product_id = p.id AND v.stock > 0) AS max_price_cents,
    p.piece_mode,
    p.included_pieces,
    p.delivery_scope,
    p.delivery_departments
   FROM products p
     JOIN shops s ON s.id = p.shop_id
     JOIN categories c ON c.id = p.category_id
     LEFT JOIN categories r ON r.id = c.parent_id
  WHERE p.status = 'published'::product_status AND s.is_active AND s.status = 'approved'::shop_status;

grant select on public.catalog_products to anon,authenticated;
grant select on public.products,public.shops,public.product_variants,public.product_images,public.categories,public.reviews to anon,authenticated;
grant select,insert,update on public.products,public.product_variants,public.product_images to authenticated;

insert into public.categories(id,slug,label) values ('00000000-0000-0000-0000-000000000010','test-category','Test');
