-- Strengthen VAlex number generation: use PostgreSQL's cryptographically random UUID
-- rather than the non-cryptographic random() PRNG. Keep the public format numeric.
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
      candidate := lpad(
        (1 + (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 15))::bit(60)::bigint % 8999999999))::text,
        10,
        '0'
      );
      begin
        insert into public.buyer_wallet_identities(user_id, valex_number)
        values (me, candidate)
        on conflict (user_id) do nothing;
      exception when unique_violation then
        -- A different account received this random number; retry.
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
