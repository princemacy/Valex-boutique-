-- Lien privé pour envoyer une vidéo depuis un téléphone, demandé par le connecteur VAlex.
-- Un lien = une vidéo, 30 minutes pour l'envoyer. Le secret du lien est gardé haché.
create table if not exists private.connector_video_links (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  api_key_id uuid not null references private.product_api_keys(id) on delete cascade,
  owner_id uuid not null,
  shop_id uuid, product_id uuid, title text, caption text,
  post_id uuid references public.video_posts(id) on delete set null,
  attempts integer not null default 0,
  finished_at timestamptz,
  expires_at timestamptz not null default now() + interval '30 minutes',
  created_at timestamptz not null default now()
);
create index if not exists connector_video_links_key_idx on private.connector_video_links (api_key_id, created_at);
create index if not exists connector_video_links_post_idx on private.connector_video_links (post_id);
alter table private.connector_video_links enable row level security;
revoke all on private.connector_video_links from public, anon, authenticated;

create or replace function public.valex_product_api_video_link_create(
  p_api_key_id uuid, p_shop_id uuid, p_product_id uuid, p_title text, p_caption text, p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_owner uuid := private.connector_video_key(p_api_key_id);
  v_shop uuid := p_shop_id;
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_caption text := nullif(btrim(coalesce(p_caption, '')), '');
  v_expires timestamptz;
begin
  if char_length(coalesce(v_title, 'titre')) not between 3 and 100 or char_length(coalesce(v_caption, '')) > 1000 then
    raise exception 'Le titre doit avoir 3 à 100 caractères et la description 1000 au maximum.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_api_key_id::text || ':video-link', 0));

  -- Envois abandonnés : on retire la fiche vide, puis les vieux liens.
  delete from public.video_posts v using private.connector_video_links l
  where l.api_key_id = p_api_key_id and l.post_id = v.id and l.finished_at is null
    and l.expires_at < now() - interval '30 minutes' and v.moderation_status = 'pending';
  delete from private.connector_video_links where api_key_id = p_api_key_id and created_at < now() - interval '2 days';
  if (select count(*) from private.connector_video_links
      where api_key_id = p_api_key_id and finished_at is null and expires_at > now()) >= 5 then
    raise exception 'Cinq liens d’envoi sont déjà ouverts. Utilisez-en un ou attendez 30 minutes.' using errcode = '22023';
  end if;

  if p_product_id is not null then
    select p.shop_id into v_shop from public.products p
    where p.id = p_product_id and p.status::text = 'published' and p.video_path is null;
    if v_shop is null or (p_shop_id is not null and p_shop_id <> v_shop) then
      raise exception 'Choisissez un produit publié, sans vidéo, de votre boutique.' using errcode = '42501';
    end if;
  end if;
  if v_shop is not null then
    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    perform set_config('request.jwt.claim.role', 'authenticated', true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    if not (public.owns_shop(v_shop) or private.influencer_shop_has_permission(v_shop, 'media.manage')) then
      raise exception 'Cette boutique ne vous a pas donné le droit de publier une vidéo.' using errcode = '42501';
    end if;
  end if;

  insert into private.connector_video_links (token_hash, api_key_id, owner_id, shop_id, product_id, title, caption)
  values (p_token_hash, p_api_key_id, v_owner, v_shop, p_product_id, v_title, v_caption)
  returning expires_at into v_expires;
  return jsonb_build_object('expires_at', v_expires);
end;
$function$;

-- Ce que la page d'envoi a le droit de montrer.
create or replace function public.valex_connector_video_link_info(p_token_hash text)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'title', l.title, 'shop', s.name, 'product', p.title, 'expires_at', l.expires_at,
    'state', case when l.finished_at is not null then 'sent' when l.expires_at <= now() then 'expired' else 'open' end,
    'status', case when l.finished_at is not null then v.moderation_status end,
    'reason', case when l.finished_at is not null then v.moderation_note end,
    'url', case when v.moderation_status = 'published' then 'https://valexboutique.store/#/videos/' || v.id::text end)
  from private.connector_video_links l
  join private.product_api_keys k on k.id = l.api_key_id and k.revoked_at is null
  left join public.video_posts v on v.id = l.post_id
  left join public.shops s on s.id = l.shop_id
  left join public.products p on p.id = l.product_id
  where l.token_hash = p_token_hash and l.created_at > now() - interval '2 days';
$function$;

create or replace function public.valex_connector_video_link_start(p_token_hash text, p_extension text, p_ticket_hash text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  l private.connector_video_links;
  v_created jsonb;
begin
  select * into l from private.connector_video_links where token_hash = p_token_hash for update;
  if l.id is null or l.finished_at is not null or l.expires_at <= now() then
    raise exception 'Ce lien a expiré ou a déjà servi. Demandez-en un nouveau à votre assistant.' using errcode = '42501';
  end if;
  -- Nouvel essai après une coupure : la fiche vide précédente est remplacée.
  if l.post_id is not null then
    delete from public.video_posts where id = l.post_id and moderation_status = 'pending';
  end if;
  v_created := public.valex_product_api_video_create(l.api_key_id, l.shop_id, l.product_id, l.title, l.caption,
    p_extension, 'lien-' || l.id::text || '-' || (l.attempts + 1)::text, p_ticket_hash);
  update private.connector_video_links
  set post_id = (v_created->>'post_id')::uuid, attempts = attempts + 1 where id = l.id;
  return jsonb_build_object('post_id', v_created->>'post_id');
end;
$function$;

create or replace function public.valex_connector_video_link_finish(p_token_hash text, p_ticket text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  l private.connector_video_links;
begin
  select * into l from private.connector_video_links where token_hash = p_token_hash for update;
  if l.id is null or l.post_id is null or l.finished_at is not null
     or (public.valex_connector_video_ticket(p_ticket)->>'id') is distinct from l.post_id::text then
    raise exception 'Cet envoi n’est plus valable. Recommencez avec le lien.' using errcode = '42501';
  end if;
  update private.connector_video_links set finished_at = now() where id = l.id;
  return jsonb_build_object('post_id', l.post_id, 'key_id', l.api_key_id);
end;
$function$;

revoke all on function public.valex_product_api_video_link_create(uuid,uuid,uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.valex_connector_video_link_info(text) from public, anon, authenticated;
revoke all on function public.valex_connector_video_link_start(text,text,text) from public, anon, authenticated;
revoke all on function public.valex_connector_video_link_finish(text,text) from public, anon, authenticated;
grant execute on function public.valex_product_api_video_link_create(uuid,uuid,uuid,text,text,text) to service_role;
grant execute on function public.valex_connector_video_link_info(text) to service_role;
grant execute on function public.valex_connector_video_link_start(text,text,text) to service_role;
grant execute on function public.valex_connector_video_link_finish(text,text) to service_role;
