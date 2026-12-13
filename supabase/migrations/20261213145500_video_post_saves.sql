create table if not exists public.video_post_saves (
  post_id uuid not null references public.video_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint video_post_saves_pkey primary key (post_id, user_id)
);
alter table public.video_post_saves enable row level security;
drop policy if exists video_post_saves_read_published on public.video_post_saves;
create policy video_post_saves_read_published on public.video_post_saves for select to anon, authenticated
using (exists (select 1 from public.video_posts p where p.id=post_id and p.moderation_status='published'));
drop policy if exists video_post_saves_insert_self on public.video_post_saves;
create policy video_post_saves_insert_self on public.video_post_saves for insert to authenticated
with check (user_id=(select auth.uid()) and exists (select 1 from public.video_posts p where p.id=post_id and p.moderation_status='published'));
drop policy if exists video_post_saves_delete_self on public.video_post_saves;
create policy video_post_saves_delete_self on public.video_post_saves for delete to authenticated
using (user_id=(select auth.uid()));
revoke all on public.video_post_saves from public;
grant select on public.video_post_saves to anon, authenticated;
grant insert, delete on public.video_post_saves to authenticated;