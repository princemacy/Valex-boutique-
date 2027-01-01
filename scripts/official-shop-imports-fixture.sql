-- Base minimale pour essayer 20261231235000_official_shop_imports.sql (aucune donnée réelle).
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA private; CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
CREATE TABLE auth.oauth_authorizations(id uuid,authorization_id text,user_id uuid,client_id uuid,status text,response_type text,resource text,scope text,expires_at timestamptz);
CREATE TABLE auth.oauth_clients(id uuid,client_name text,client_type text,registration_type text,token_endpoint_auth_method text,client_secret_hash text,redirect_uris text,deleted_at timestamptz);
CREATE TABLE auth.oauth_consents(client_id uuid,user_id uuid,scopes text,revoked_at timestamptz);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.profiles(id uuid PRIMARY KEY,is_blocked boolean NOT NULL DEFAULT false);
CREATE TABLE public.shops(id uuid PRIMARY KEY,owner_id uuid,name text,status text DEFAULT 'approved',is_active boolean DEFAULT true,is_demo boolean DEFAULT false);
CREATE TABLE public.app_settings(key text PRIMARY KEY,value text);
INSERT INTO public.app_settings VALUES('order_delivery_hours','72');
CREATE TABLE public.shop_delivery(shop_id uuid PRIMARY KEY,mode text DEFAULT 'separate',fee_cents bigint DEFAULT 0,delay_label text DEFAULT '48h',
  dept_fees jsonb NOT NULL DEFAULT '{}',zones text,CONSTRAINT shop_delivery_no_department_grid CHECK(dept_fees='{}'::jsonb));
GRANT SELECT,INSERT,UPDATE ON public.shop_delivery TO authenticated;
CREATE TABLE public.products(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid,title text,status text DEFAULT 'draft',is_demo boolean DEFAULT false,
  base_price_cents bigint,ship_mode text,ship_fee_cents bigint,public_code text,price_drop_count int DEFAULT 0,
  views bigint DEFAULT 0,updated_at timestamptz,compare_at_cents bigint,price_set_at timestamptz DEFAULT now(),published_at timestamptz);
CREATE TABLE public.product_variants(id uuid DEFAULT gen_random_uuid(),product_id uuid,price_cents bigint);
CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),number text,shop_id uuid,status text DEFAULT 'pending',payment_status text DEFAULT 'unpaid',
  seller_decision text DEFAULT 'pending',delivery_mode text DEFAULT 'delivery',due_by timestamptz,
  subtotal_cents bigint DEFAULT 0,shipping_cents bigint DEFAULT 0);
CREATE TABLE public.order_items(order_id uuid,product_id uuid,title text,variant_label text,qty int);
CREATE TABLE public.notifications(user_id uuid,kind text,title text,body text,data jsonb,dedupe_key text UNIQUE);
CREATE FUNCTION public.notify_user(p_user uuid,p_kind text,p_title text,p_body text DEFAULT NULL,p_dedupe_key text DEFAULT NULL,p_data jsonb DEFAULT '{}') RETURNS uuid
 LANGUAGE plpgsql AS $$ begin insert into public.notifications values(p_user,p_kind,p_title,p_body,p_data,p_dedupe_key) on conflict(dedupe_key) do nothing; return null; end $$;
CREATE TABLE private.product_api_keys(id uuid PRIMARY KEY,owner_id uuid,label text,key_prefix text,key_hash text,scopes text[],auth_type text DEFAULT 'oauth',oauth_client_id uuid,
  oauth_client_name text,rate_limit_per_minute int DEFAULT 60,created_at timestamptz DEFAULT now(),expires_at timestamptz,revoked_at timestamptz);
CREATE TABLE public.influencer_shop_access(influencer_id uuid,shop_id uuid,status text,permissions text[]);
CREATE TABLE public.seller_partner_agreements(partner_id uuid,seller_id uuid,shop_id uuid,status text,accepted_terms boolean,starts_at timestamptz,ends_at timestamptz,permissions text[]);
CREATE FUNCTION private.influencer_program_user_is_approved(uuid) RETURNS boolean LANGUAGE sql AS 'select false';
CREATE FUNCTION public.valex_product_api_key_create(p_owner_id uuid,p_label text,p_key_prefix text,p_key_hash text,p_scopes text[],p_expires_at timestamptz) RETURNS jsonb
 LANGUAGE plpgsql AS $$ declare v uuid:=gen_random_uuid(); begin insert into private.product_api_keys(id,owner_id,label,key_prefix,key_hash,scopes) values(v,p_owner_id,p_label,p_key_prefix,p_key_hash,p_scopes); return jsonb_build_object('id',v); end $$;
CREATE FUNCTION public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean) RETURNS jsonb LANGUAGE sql AS 'select null::jsonb';
CREATE FUNCTION private.orders_start_delivery_clock() RETURNS trigger LANGUAGE plpgsql AS 'begin return new; end';
CREATE TRIGGER orders_start_delivery_clock BEFORE UPDATE OF seller_decision ON public.orders FOR EACH ROW EXECUTE FUNCTION private.orders_start_delivery_clock();
CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql AS 'select false';
CREATE FUNCTION public.guard_product() RETURNS trigger LANGUAGE plpgsql AS 'begin return new; end';
CREATE TRIGGER guard_product BEFORE INSERT OR UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.guard_product();
CREATE FUNCTION public.enforce_order_delivery_fee_cap() RETURNS trigger LANGUAGE plpgsql AS 'begin return new; end';
CREATE TRIGGER orders_delivery_fee_cap BEFORE INSERT OR UPDATE OF subtotal_cents,shipping_cents ON public.orders FOR EACH ROW EXECUTE FUNCTION public.enforce_order_delivery_fee_cap();
