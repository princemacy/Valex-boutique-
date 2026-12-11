begin;

create or replace function public.video_posts_sync_author()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_first_name text;
  v_last_name text;
  v_username text;
  v_avatar_url text;
begin
  if auth.uid() is not null and auth.uid() <> new.user_id then
    raise exception 'Vous ne pouvez publier qu’en votre propre nom.' using errcode = '42501';
  end if;

  select p.first_name, p.last_name, p.username, p.avatar_url
    into v_first_name, v_last_name, v_username, v_avatar_url
  from public.profiles p
  where p.id = new.user_id;

  new.author_name := coalesce(
    nullif(btrim(concat_ws(' ', v_first_name, v_last_name)), ''),
    nullif(btrim(v_username), ''),
    'Membre VAlex'
  );
  new.author_avatar_url := nullif(btrim(v_avatar_url), '');

  if new.shop_id is not null
     and auth.uid() is not null
     and not exists (
       select 1
       from public.shops s
       where s.id = new.shop_id
         and s.status = 'approved'
         and s.is_active = true
         and s.is_demo = false
         and (
           s.owner_id = auth.uid()
           or private.influencer_shop_has_permission(new.shop_id, 'media.manage')
         )
     ) then
    raise exception 'Vous ne pouvez associer cette vidéo qu’à une boutique approuvée que vous êtes autorisé à gérer.' using errcode = '42501';
  end if;

  return new;
end;
$$;

commit;
