-- P0-01: Correct the Haitian phone regex for saved buyer payout details.
-- Prepared only. Do NOT apply to production without the owner's explicit approval.
create or replace function public.buyer_wallet_payout_set(p_method text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  me uuid := auth.uid();
  p public.buyer_wallet_payout_methods%rowtype;
begin
  if me is null then
    raise exception 'Connectez-vous.';
  end if;

  if p_method not in ('moncash','natcash')
     or p_phone !~ E'^\\\\+509[0-9]{8}$' then
    raise exception 'Moyen ou numéro invalide.';
  end if;

  insert into public.buyer_wallet_payout_methods(user_id,method,phone)
  values(me,p_method,p_phone)
  on conflict(user_id) do nothing;

  select * into p
  from public.buyer_wallet_payout_methods
  where user_id=me;

  if p.method<>p_method or p.phone<>p_phone then
    raise exception 'Un numéro de retrait est déjà enregistré pour ce compte. Contactez le support pour une modification sécurisée.';
  end if;

  return jsonb_build_object(
    'configured',true,
    'method',p.method,
    'phone_masked','+509 ••••'||right(p.phone,4),
    'created_at',p.created_at
  );
end
$function$;
