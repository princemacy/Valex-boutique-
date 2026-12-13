-- VAlex Video V4: persistent social interactions.
-- Additive migration; existing video upload and moderation flows remain unchanged.

create table if not exists public.video_post_likes (
  post_id uuid not null references public.video_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint video_post_likes_pkey primary key (post_id, user_id)
);

create table if not exists public.video_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.video_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid null references public.video_post_comments(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint video_post_comments_content_length check (
    char_length(btrim(content)) between 1 and 500
  )
);

create table if not exists public.video_comment_likes (
  comment_id uuid not null references public.video_post_comments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint video_comment_likes_pkey primary key (comment_id, user_id)
);

create index if not exists video_post_comments_post_created_idx
  on public.video_post_comments(post_id, created_at desc);
create index if not exists video_post_comments_parent_idx
  on public.video_post_comments(parent_id, created_at asc)
  where parent_id is not null;
create index if not exists video_comment_likes_comment_idx
  on public.video_comment_likes(comment_id);

alter table public.video_post_likes enable row level security;
alter table public.video_post_comments enable row level security;
alter table public.video_comment_likes enable row level security;

drop policy if exists video_post_likes_read_published on public.video_post_likes;
create policy video_post_likes_read_published
on public.video_post_likes for select to anon, authenticated
using (exists (
  select 1 from public.video_posts p
  where p.id = post_id and p.moderation_status = 'published'
));

drop policy if exists video_post_likes_insert_self on public.video_post_likes;
create policy video_post_likes_insert_self
on public.video_post_likes for insert to authenticated
with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.video_posts p
    where p.id = post_id and p.moderation_status = 'published'
  )
);

drop policy if exists video_post_likes_delete_self on public.video_post_likes;
create policy video_post_likes_delete_self
on public.video_post_likes for delete to authenticated
using (user_id = (select auth.uid()));

drop policy if exists video_post_comments_read_published on public.video_post_comments;
create policy video_post_comments_read_published
on public.video_post_comments for select to anon, authenticated
using (exists (
  select 1 from public.video_posts p
  where p.id = post_id and p.moderation_status = 'published'
));

drop policy if exists video_post_comments_insert_self on public.video_post_comments;
create policy video_post_comments_insert_self
on public.video_post_comments for insert to authenticated
with check (
  user_id = (select auth.uid())
  and char_length(btrim(content)) between 1 and 500
  and exists (
    select 1 from public.video_posts p
    where p.id = post_id and p.moderation_status = 'published'
  )
  and (
    parent_id is null or exists (
      select 1 from public.video_post_comments parent
      where parent.id = parent_id and parent.post_id = post_id
    )
  )
);

drop policy if exists video_post_comments_delete_self on public.video_post_comments;
create policy video_post_comments_delete_self
on public.video_post_comments for delete to authenticated
using (user_id = (select auth.uid()));

drop policy if exists video_comment_likes_read_published on public.video_comment_likes;
create policy video_comment_likes_read_published
on public.video_comment_likes for select to anon, authenticated
using (exists (
  select 1 from public.video_post_comments c
  join public.video_posts p on p.id = c.post_id
  where c.id = comment_id and p.moderation_status = 'published'
));

drop policy if exists video_comment_likes_insert_self on public.video_comment_likes;
create policy video_comment_likes_insert_self
on public.video_comment_likes for insert to authenticated
with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.video_post_comments c
    join public.video_posts p on p.id = c.post_id
    where c.id = comment_id and p.moderation_status = 'published'
  )
);

drop policy if exists video_comment_likes_delete_self on public.video_comment_likes;
create policy video_comment_likes_delete_self
on public.video_comment_likes for delete to authenticated
using (user_id = (select auth.uid()));

revoke all on public.video_post_likes, public.video_post_comments, public.video_comment_likes from public;
grant select on public.video_post_likes, public.video_post_comments, public.video_comment_likes to anon, authenticated;
grant insert, delete on public.video_post_likes, public.video_post_comments, public.video_comment_likes to authenticated;
