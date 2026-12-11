begin;

create table if not exists public.video_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  shop_id uuid null references public.shops(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 3 and 100),
  category text not null check (category in ('Application','Service','Promotion','Démonstration / tutoriel','Annonce','Événement','Autre')),
  caption text null check (caption is null or char_length(caption) <= 1000),
  author_name text not null check (char_length(btrim(author_name)) between 1 and 80),
  author_avatar_url text null,
  storage_path text not null unique,
  created_at timestamptz not null default now(),
  constraint video_posts_storage_path_owner check (storage_path like user_id::text || '/%'),
  constraint video_posts_storage_path_ext check (storage_path ~* '\\.(mp4|webm|mov|m4v)$')
);

create index if not exists video_posts_created_at_idx on public.video_posts (created_at desc);
create index if not exists video_posts_shop_created_at_idx on public.video_posts (shop_id, created_at desc);

alter table public.video_posts enable row level security;
revoke all on public.video_posts from anon, authenticated;
grant select on public.video_posts to anon, authenticated;
grant insert, update, delete on public.video_posts to authenticated;

drop policy if exists video_posts_public_read on public.video_posts;
create policy video_posts_public_read on public.video_posts for select using (true);

drop policy if exists video_posts_owner_insert on public.video_posts;
create policy video_posts_owner_insert on public.video_posts for insert to authenticated
  with check ((select auth.uid()) = user_id and storage_path like (select auth.uid())::text || '/%');

drop policy if exists video_posts_owner_update on public.video_posts;
create policy video_posts_owner_update on public.video_posts for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and storage_path like (select auth.uid())::text || '/%');

drop policy if exists video_posts_owner_delete on public.video_posts;
create policy video_posts_owner_delete on public.video_posts for delete to authenticated
  using ((select auth.uid()) = user_id);

commit;
