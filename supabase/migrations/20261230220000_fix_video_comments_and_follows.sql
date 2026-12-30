-- 1) Commentaires : la regle d'insertion lisait sa propre table (recursion infinie).
create or replace function private.video_comment_parent_ok(p_parent uuid, p_post uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_parent is null or exists (
    select 1 from public.video_post_comments c
    where c.id = p_parent and c.post_id = p_post and c.parent_id is null)
$$;
revoke all on function private.video_comment_parent_ok(uuid, uuid) from public, anon;
grant execute on function private.video_comment_parent_ok(uuid, uuid) to authenticated;

drop policy video_post_comments_insert_self on public.video_post_comments;
create policy video_post_comments_insert_self on public.video_post_comments
for insert to authenticated with check (
  user_id = (select auth.uid())
  and char_length(btrim(content)) between 1 and 500
  and exists (select 1 from public.video_posts p where p.id = post_id and p.moderation_status = 'published')
  and private.video_comment_parent_ok(parent_id, post_id));

-- 2) Un vendeur peut aussi suivre les autres boutiques (jamais la sienne).
drop policy follows_insert_buyer_only on public.follows;
create policy follows_insert_other_shop on public.follows
for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.shops s where s.id = follows.shop_id
    and s.owner_id <> (select auth.uid()) and s.is_active and s.status::text = 'approved'));

-- 3) Suivre la boutique = suivre la personne, et inversement.
create or replace function private.sync_shop_follow()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.video_creator_follows(follower_id, creator_id)
    select new.user_id, s.owner_id from public.shops s
    where s.id = new.shop_id and s.owner_id <> new.user_id
    on conflict do nothing;
  else
    delete from public.video_creator_follows f using public.shops s
    where s.id = old.shop_id and f.follower_id = old.user_id and f.creator_id = s.owner_id;
  end if;
  return null;
end $$;

create or replace function private.sync_creator_follow()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.follows(user_id, shop_id)
    select new.follower_id, s.id from public.shops s
    where s.owner_id = new.creator_id and s.is_active and s.status::text = 'approved'
    on conflict do nothing;
  else
    delete from public.follows f using public.shops s
    where s.owner_id = old.creator_id and f.shop_id = s.id and f.user_id = old.follower_id;
  end if;
  return null;
end $$;
revoke all on function private.sync_shop_follow(), private.sync_creator_follow() from public, anon, authenticated;

create trigger follows_sync_creator after insert or delete on public.follows
for each row execute function private.sync_shop_follow();
create trigger creator_follows_sync_shop after insert or delete on public.video_creator_follows
for each row execute function private.sync_creator_follow();

-- Abonnements deja existants.
insert into public.follows(user_id, shop_id)
select f.follower_id, s.id from public.video_creator_follows f
join public.shops s on s.owner_id = f.creator_id and s.is_active and s.status::text = 'approved'
on conflict do nothing;
insert into public.video_creator_follows(follower_id, creator_id)
select f.user_id, s.owner_id from public.follows f join public.shops s on s.id = f.shop_id
where s.owner_id <> f.user_id
on conflict do nothing;
