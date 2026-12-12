-- Read-only regex regression assertions for P0-01.
-- Run only in an isolated test database; this file does not call wallet RPCs.
do $$
begin
  if not ('+50912345678' ~ E'^\\\\+509[0-9]{8}$') then raise exception 'Valid Haitian phone was rejected'; end if;
  if ('50912345678' ~ E'^\\\\+509[0-9]{8}$') then raise exception 'Phone without plus was accepted'; end if;
  if ('+5091234567' ~ E'^\\\\+509[0-9]{8}$') then raise exception 'Short phone was accepted'; end if;
  if ('+509123456789' ~ E'^\\\\+509[0-9]{8}$') then raise exception 'Long phone was accepted'; end if;
end
$$;
