do $$
begin
  if not exists (
    select 1 from vault.decrypted_secrets
    where name = 'tranzak_sk_live'
      and decrypted_secret like 'tk_live_%'
  ) then
    raise exception 'La clé API Tranzak Live n''est pas présente ou ne porte pas le préfixe attendu.';
  end if;

  update public.payment_providers
  set mode = 'live',
      active = false
  where code = 'tranzak';

  if not found then
    raise exception 'Le fournisseur Tranzak doit être enregistré avant la mise en production.';
  end if;
end
$$;