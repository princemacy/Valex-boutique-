alter table private.product_api_keys drop constraint if exists product_api_keys_scopes_check;
alter table private.product_api_keys add constraint product_api_keys_scopes_check check(scopes <@ array['products:read:public','products:read:owned','mcp:products:read']::text[]);
create or replace function public.valex_product_api_key_create(p_owner_id uuid,p_label text,p_key_prefix text,p_key_hash text,p_scopes text[],p_expires_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare v_active integer;v_row private.product_api_keys;
begin
 if p_owner_id is null or char_length(trim(p_label)) not between 2 and 64 or p_key_prefix is null or p_key_hash is null
  or coalesce(cardinality(p_scopes),0)=0
  or not(p_scopes <@ array['products:read:public','products:read:owned','mcp:products:read']::text[])
  or not(p_scopes && array['products:read:public','products:read:owned']::text[])
  or (p_expires_at is not null and p_expires_at<=now()) then raise exception 'Invalid API key parameters' using errcode='22023';end if;
 if not exists(select 1 from public.shops s where s.owner_id=p_owner_id) then raise exception 'Une boutique VAlex doit être associée au compte.' using errcode='42501';end if;
 select count(*) into v_active from private.product_api_keys k where k.owner_id=p_owner_id and k.revoked_at is null and (k.expires_at is null or k.expires_at>now());
 if v_active>=5 then raise exception 'Limite de cinq clés actives atteinte.' using errcode='23514';end if;
 insert into private.product_api_keys(owner_id,label,key_prefix,key_hash,scopes,expires_at,rate_limit_per_minute) values(p_owner_id,trim(p_label),p_key_prefix,p_key_hash,p_scopes,p_expires_at,60) returning * into v_row;
 return jsonb_build_object('id',v_row.id,'label',v_row.label,'key_prefix',v_row.key_prefix,'scopes',v_row.scopes,'rate_limit_per_minute',v_row.rate_limit_per_minute,'created_at',v_row.created_at,'expires_at',v_row.expires_at);
end $$;
revoke all on function public.valex_product_api_key_create(uuid,text,text,text,text[],timestamptz) from public,anon,authenticated;
grant execute on function public.valex_product_api_key_create(uuid,text,text,text,text[],timestamptz) to service_role;
