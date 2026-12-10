-- Give each buyer wallet a permanent, random VAlex identification number.
-- This identifier is not a credential and never authorizes a withdrawal or transfer.
create table if not exists public.buyer_wallet_identities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  valex_number text not null unique
    check (valex_number ~ '^[0-9]{10}$'),
  created_at timestamptz not null default now()
);

alter table public.buyer_wallet_identities enable row level security;
revoke all on public.buyer_wallet_identities from anon, authenticated;
grant all on public.buyer_wallet_identities to service_role;

create or replace function public.my_buyer_wallet_identity()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  current_number text;
  candidate text;
begin
  if me is null then
    raise exception 'Connectez-vous pour consulter votre identité VAlex.';
  end if;

  select valex_number into current_number
  from public.buyer_wallet_identities
  where user_id = me;

  if current_number is null then
    loop
      candidate := lpad((floor(random() * 9000000000)::bigint + 1000000000)::text, 10, '0');
      begin
        insert into public.buyer_wallet_identities(user_id, valex_number)
        values (me, candidate)
        on conflict (user_id) do nothing;
      exception when unique_violation then
        -- A different account received this randomly generated number; retry.
        continue;
      end;

      select valex_number into current_number
      from public.buyer_wallet_identities
      where user_id = me;

      exit when current_number is not null;
    end loop;
  end if;

  return jsonb_build_object(
    'configured', true,
    'valex_number', current_number,
    'account_type', 'buyer_wallet',
    'created_at', (select created_at from public.buyer_wallet_identities where user_id = me)
  );
end;
$$;

revoke all on function public.my_buyer_wallet_identity() from public, anon;
grant execute on function public.my_buyer_wallet_identity() to authenticated;
