insert into public.app_settings(key,value,updated_at)
    values ('influencer_email_enabled','off',now())
    on conflict(key) do update set value='off',updated_at=now();
