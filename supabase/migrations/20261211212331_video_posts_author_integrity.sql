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
         and s.owner_id = auth.uid()
         and s.status = 'approved'
         and s.is_active = true
         and s.is_demo = false
     ) then
    raise exception 'Vous ne pouvez associer cette vidéo qu’à votre boutique approuvée.' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists video_posts_sync_author on public.video_posts;
create trigger video_posts_sync_author
before insert or update of user_id, shop_id, author_name, author_avatar_url
on public.video_posts
for each row execute function public.video_posts_sync_author();

drop policy if exists video_posts_owner_insert on public.video_posts;
create policy video_posts_owner_insert
on public.video_posts
for insert to authenticated
with check ((select auth.uid()) = user_id and storage_path like (select auth.uid())::text || '/%');

drop policy if exists video_posts_owner_update on public.video_posts;
create policy video_posts_owner_update
on public.video_posts
for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id and storage_path like (select auth.uid())::text || '/%');

drop policy if exists video_posts_owner_delete on public.video_posts;
create policy video_posts_owner_delete
on public.video_posts
for delete to authenticated
using ((select auth.uid()) = user_id);

commit;
