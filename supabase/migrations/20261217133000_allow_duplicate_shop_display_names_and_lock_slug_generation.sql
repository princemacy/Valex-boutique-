-- VAlex: a public display name is not a unique shop identifier.
-- The shop slug remains unique and is generated with a deterministic suffix.
-- The public contact number remains unique per shop.
begin;

drop index if exists public.shops_name_normalized_uq;

create or replace function public.guard_shop_identity_unique()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_phone text;
begin
  v_phone := regexp_replace(
    coalesce(nullif(btrim(new.phone), ''), nullif(btrim(new.whatsapp), ''), ''),
    '[^0-9]', '', 'g'
  );

  if left(v_phone, 3) = '509' and length(v_phone) = 11 then
    v_phone := substr(v_phone, 4);
  end if;

  if v_phone <> '' and length(v_phone) <> 8 then
    raise exception using
      errcode = '23514',
      message = 'Le numéro de contact de la boutique doit contenir 8 chiffres haïtiens.';
  end if;

  if v_phone <> '' and exists (
    select 1
    from public.shops s
    where s.id is distinct from new.id
      and regexp_replace(
        regexp_replace(coalesce(s.phone, ''), '[^0-9]', '', 'g'),
        '^509', ''
      ) = v_phone
  ) then
    raise exception using
      errcode = '23505',
      message = 'Ce numéro est déjà associé à une autre boutique.';
  end if;

  if v_phone = '' then
    new.phone := null;
    new.whatsapp := null;
  else
    -- One public contact number per shop; phone and WhatsApp share it.
    new.phone := v_phone;
    new.whatsapp := v_phone;
  end if;

  return new;
end;
$function$;

create or replace function public.create_shop(
  p_name text,
  p_activity text,
  p_description text,
  p_department text,
  p_city text,
  p_phone text,
  p_logo_url text,
  p_referral_code text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  me uuid := auth.uid();
  v_slug text;
  v_base text;
  v_n integer := 2;
  v_shop uuid;
  v_ref uuid;
  v_ref_error text;
  v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
  v_code text := nullif(upper(btrim(coalesce(p_referral_code, ''))), '');
  v_inv_count integer := 0;
  v_invitation uuid;
begin
  if me is null then
    raise exception 'Connectez-vous pour ouvrir une boutique.';
  end if;

  if exists (select 1 from public.shops where owner_id = me) then
    raise exception 'Vous avez deja une boutique.';
  end if;

  if exists (select 1 from public.profiles where id = me and is_blocked) then
    raise exception 'Ce compte est suspendu.';
  end if;

  if not exists (select 1 from public.profiles where id = me and age >= 18) then
    raise exception 'Vous devez confirmer que vous avez au moins 18 ans pour ouvrir une boutique.';
  end if;

  if length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'Donnez un nom a votre boutique.';
  end if;

  if length(btrim(coalesce(p_activity, ''))) < 4 then
    raise exception 'Decrivez ce que vous vendez en une phrase.';
  end if;

  if nullif(btrim(coalesce(p_department, '')), '') is null
     or nullif(btrim(coalesce(p_city, '')), '') is null then
    raise exception 'Choisissez un departement et une ville.';
  end if;

  if nullif(btrim(coalesce(p_phone, '')), '') is not null
     and btrim(p_phone) !~ '^[0-9]{8}$' then
    raise exception 'Le numéro affiché doit contenir exactement 8 chiffres.';
  end if;

  if v_logo is not null and (length(v_logo) > 300 or v_logo !~ '^[A-Za-z0-9/_.-]+$') then
    raise exception 'Logo invalide.';
  end if;

  v_base := private.shop_slugify(p_name);

  -- Shop creation is infrequent. A transaction-level lock prevents two
  -- simultaneous requests from selecting the same available slug.
  perform pg_advisory_xact_lock(hashtextextended('valex:shop-slug-allocation', 0));

  v_slug := v_base;
  loop
    exit when not exists (select 1 from public.shops where slug = v_slug);

    if v_n <= 50 then
      v_slug := left(v_base, 55) || '-' || v_n::text;
      v_n := v_n + 1;
    else
      -- Keep retrying until the unique slug index confirms this candidate is free.
      v_slug := left(v_base, 50) || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 9);
    end if;
  end loop;

  insert into public.shops(
    owner_id, name, slug, activity, description, department, city, phone, whatsapp, logo_url
  ) values (
    me, btrim(p_name), v_slug, btrim(p_activity),
    nullif(btrim(coalesce(p_description, '')), ''),
    btrim(p_department), btrim(p_city),
    nullif(btrim(coalesce(p_phone, '')), ''),
    nullif(btrim(coalesce(p_phone, '')), ''),
    v_logo
  ) returning id into v_shop;

  if v_code is not null then
    begin
      v_ref := private.referral_attach(v_shop, me, v_code);
    exception when others then
      v_ref := null;
      v_ref_error := sqlerrm;
    end;
  end if;

  select count(*), (array_agg(id order by accepted_at desc))[1]
  into v_inv_count, v_invitation
  from public.influencer_shop_invitations
  where accepted_by = me and status = 'accepted';

  if v_inv_count = 1 then
    update public.influencer_shop_invitations
    set status = 'shop_created', shop_id = v_shop, updated_at = now()
    where id = v_invitation;
  end if;

  return jsonb_build_object(
    'shop_id', v_shop,
    'slug', v_slug,
    'referral_attached', v_ref is not null,
    'referral_error', v_ref_error
  );
end;
$function$;

comment on function public.create_shop(text, text, text, text, text, text, text, text) is
  'Creates one shop per owner. Display names may repeat; unique slugs are allocated under a transaction lock, while public contact numbers remain unique.';

notify pgrst, 'reload schema';

commit;
