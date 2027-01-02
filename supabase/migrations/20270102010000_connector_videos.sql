-- Le connecteur VAlex peut publier des vidéos : générales (tout genre) ou liées à un produit.
-- Mêmes règles que le site : quota d'envoi, droits sur la boutique, contrôle automatique avant publication.
alter table private.product_api_keys drop constraint if exists product_api_keys_scopes_check;
alter table private.product_api_keys add constraint product_api_keys_scopes_check check (scopes <@ array[
  'products:read:public','products:read:owned','products:read:delegated','mcp:products:read',
  'products:create','products:update','products:delete','media:upload','media:delete',
  'mcp:products:write','products:publish','videos:publish']::text[]);

-- Une ligne par vidéo envoyée par le connecteur. Le ticket est un secret temporaire, gardé haché,
-- qui permet au seul fichier de cette vidéo d'être envoyé, contrôlé puis publié.
create table if not exists private.connector_videos (
  post_id uuid primary key references public.video_posts(id) on delete cascade,
  api_key_id uuid not null references private.product_api_keys(id) on delete cascade,
  owner_id uuid not null,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 128),
  ticket_hash text not null unique check (ticket_hash ~ '^[a-f0-9]{64}$'),
  ticket_started_at timestamptz not null default now(),
  ticket_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (api_key_id, idempotency_key)
);
alter table private.connector_videos enable row level security;
revoke all on private.connector_videos from public, anon, authenticated;

create or replace function private.connector_video_key(p_api_key_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare v_owner uuid;
begin
  select k.owner_id into v_owner
  from private.product_api_keys k
  join public.profiles p on p.id = k.owner_id and p.is_blocked is not true
  where k.id = p_api_key_id and k.revoked_at is null
    and (k.expires_at is null or k.expires_at > now())
    and 'videos:publish' = any(k.scopes);
  if v_owner is null then
    raise exception 'Autorisation de publier des vidéos absente.' using errcode = '42501';
  end if;
  return v_owner;
end;
$function$;
revoke all on function private.connector_video_key(uuid) from public, anon, authenticated;

create or replace function public.valex_product_api_video_create(
  p_api_key_id uuid, p_shop_id uuid, p_product_id uuid, p_title text, p_caption text,
  p_extension text, p_idempotency_key text, p_ticket_hash text)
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
  v_post public.video_posts;
begin
  if p_extension is null or p_extension not in ('mp4', 'webm', 'mov')
     or p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 128
     or char_length(coalesce(v_title, 'titre')) not between 3 and 100
     or char_length(coalesce(v_caption, '')) > 1000 then
    raise exception 'Titre (3 à 100 caractères), description (1000 maximum), format ou identifiant d’envoi invalide.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_api_key_id::text || ':video:' || p_idempotency_key, 0));
  select v.* into v_post from private.connector_videos c
  join public.video_posts v on v.id = c.post_id
  where c.api_key_id = p_api_key_id and c.idempotency_key = p_idempotency_key;
  if v_post.id is not null then
    return jsonb_build_object('post_id', v_post.id, 'status', v_post.moderation_status, 'replayed', true);
  end if;

  -- Les contrôles existants de video_posts s'appliquent au nom du titulaire de la clé.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated')::text, true);

  if p_product_id is not null then
    select p.shop_id into v_shop from public.products p where p.id = p_product_id;
    if v_shop is null or (p_shop_id is not null and p_shop_id <> v_shop) then
      raise exception 'Produit introuvable dans cette boutique.' using errcode = '42501';
    end if;
  end if;
  perform private.consume_upload_quota('video-post', v_owner, false);

  insert into public.video_posts (user_id, shop_id, publication_type, requested_product_id, title, category, caption, author_name, storage_path)
  values (v_owner, v_shop, case when p_product_id is null then 'general' else 'product' end, p_product_id,
    coalesce(v_title, 'Publication vidéo'), 'Autre', v_caption, 'Membre VAlex',
    v_owner::text || '/r2-' || gen_random_uuid()::text || '.' || p_extension)
  returning * into v_post;
  insert into private.connector_videos (post_id, api_key_id, owner_id, idempotency_key, ticket_hash, ticket_expires_at)
  values (v_post.id, p_api_key_id, v_owner, p_idempotency_key, p_ticket_hash, now() + interval '20 minutes');
  return jsonb_build_object('post_id', v_post.id, 'status', v_post.moderation_status, 'replayed', false);
end;
$function$;

-- Lecture par ticket : rend seulement la vidéo de ce ticket, tant que la clé reste active.
create or replace function public.valex_connector_video_ticket(p_ticket text)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_build_object('id', v.id, 'user_id', v.user_id, 'storage_path', v.storage_path,
    'moderation_status', v.moderation_status, 'moderation_categories', v.moderation_categories,
    'moderation_provider', v.moderation_provider, 'moderation_confidence', v.moderation_confidence,
    'moderation_version', v.moderation_version)
  from private.connector_videos c
  join public.video_posts v on v.id = c.post_id and v.user_id = c.owner_id
  join private.product_api_keys k on k.id = c.api_key_id and k.revoked_at is null
    and (k.expires_at is null or k.expires_at > now()) and 'videos:publish' = any(k.scopes)
  join public.profiles p on p.id = c.owner_id and p.is_blocked is not true
  where p_ticket ~ '^vvt_[A-Za-z0-9_-]{43}$'
    and c.ticket_hash = encode(sha256(convert_to(p_ticket, 'UTF8')), 'hex')
    and c.ticket_expires_at > now();
$function$;

create or replace function public.valex_product_api_video_retry(p_api_key_id uuid, p_post_id uuid, p_ticket_hash text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_owner uuid := private.connector_video_key(p_api_key_id);
  v_post public.video_posts;
  v_started timestamptz;
begin
  select v.* into v_post from public.video_posts v
  where v.id = p_post_id and v.user_id = v_owner;
  select c.ticket_started_at into v_started from private.connector_videos c
  where c.post_id = p_post_id and c.owner_id = v_owner for update;
  if v_post.id is null or v_started is null then
    raise exception 'Vidéo introuvable parmi celles envoyées par le connecteur.' using errcode = '42501';
  end if;
  if not (v_post.moderation_status = 'pending'
      or (v_post.moderation_status = 'quarantined' and v_post.moderation_categories ? 'technical_review')) then
    raise exception 'Cette vidéo a déjà reçu sa décision.' using errcode = '22023';
  end if;
  if v_started > now() - interval '3 minutes' then
    raise exception 'Le contrôle est déjà en cours. Attendez trois minutes.' using errcode = '22023';
  end if;
  update private.connector_videos
  set api_key_id = p_api_key_id, ticket_hash = p_ticket_hash,
      ticket_started_at = now(), ticket_expires_at = now() + interval '20 minutes'
  where post_id = p_post_id;
  return jsonb_build_object('post_id', p_post_id);
end;
$function$;

create or replace function public.valex_product_api_video_list(
  p_api_key_id uuid, p_post_id uuid default null, p_limit integer default 20, p_offset integer default 0)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_owner uuid := private.connector_video_key(p_api_key_id);
begin
  return jsonb_build_object('object', 'list', 'data', coalesce((
    select jsonb_agg(jsonb_build_object(
      'post_id', q.id, 'title', q.title, 'caption', q.caption, 'category', q.category,
      'type', q.publication_type, 'shop_id', q.shop_id, 'product_id', coalesce(q.product_id, q.requested_product_id),
      'status', q.moderation_status, 'reason', q.moderation_note, 'views', q.views, 'created_at', q.created_at,
      'url', case when q.moderation_status = 'published' then 'https://valexboutique.store/#/videos/' || q.id::text end
    ) order by q.created_at desc)
    from (
      select * from public.video_posts v
      where v.user_id = v_owner and (p_post_id is null or v.id = p_post_id)
      order by v.created_at desc
      limit least(greatest(coalesce(p_limit, 20), 1), 50) offset greatest(coalesce(p_offset, 0), 0)
    ) q), '[]'::jsonb));
end;
$function$;

revoke all on function public.valex_product_api_video_create(uuid,uuid,uuid,text,text,text,text,text) from public, anon, authenticated;
revoke all on function public.valex_product_api_video_retry(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.valex_product_api_video_list(uuid,uuid,integer,integer) from public, anon, authenticated;
revoke all on function public.valex_connector_video_ticket(text) from public;
grant execute on function public.valex_product_api_video_create(uuid,uuid,uuid,text,text,text,text,text) to service_role;
grant execute on function public.valex_product_api_video_retry(uuid,uuid,text) to service_role;
grant execute on function public.valex_product_api_video_list(uuid,uuid,integer,integer) to service_role;
grant execute on function public.valex_connector_video_ticket(text) to anon, service_role;

-- Nouvelle autorisation acceptée à la création d'une clé et à la connexion d'un assistant.
do $migration$
declare
  v_def text := pg_get_functiondef('public.valex_product_api_key_create(uuid,text,text,text,text[],timestamptz)'::regprocedure);
  v_old constant text := '''mcp:products:write'',''products:publish''';
  v_anchor constant text := '  IF p_allow_update AND v_owner_shop THEN
    v_scopes := array_append(v_scopes,''products:update'');
  END IF;
';
begin
  if position('videos:publish' in v_def) = 0 then
    if position(v_old in v_def) = 0 then raise exception 'key_create : repère introuvable'; end if;
    execute replace(v_def, v_old, v_old || ',''videos:publish''');
  end if;
  if to_regprocedure('public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean,boolean,boolean)') is null then
    v_def := pg_get_functiondef('public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean,boolean)'::regprocedure);
    if position(v_anchor in v_def) = 0 or position('p_allow_update boolean DEFAULT false)' in v_def) = 0 then
      raise exception 'oauth_connection_activate : repère introuvable';
    end if;
    v_def := replace(v_def, 'p_allow_update boolean DEFAULT false)', 'p_allow_update boolean DEFAULT false, p_allow_videos boolean DEFAULT false)');
    v_def := replace(v_def, v_anchor, v_anchor || '  -- Publier des vidéos au nom de la personne : accord séparé.
  IF p_allow_videos IS TRUE THEN
    v_scopes := array_append(v_scopes,''videos:publish'');
  END IF;
');
    drop function public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean,boolean);
    execute v_def;
    revoke all on function public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean,boolean,boolean) from public, anon, authenticated;
    grant execute on function public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean,boolean,boolean) to service_role;
  end if;
end
$migration$;
