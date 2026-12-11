-- Track the full delivery lifecycle of seller-partner invitations.
-- A Brevo 201/messageId only means the provider accepted the request; it is not proof of inbox delivery.

alter table public.seller_partner_invitations
  add column if not exists email_status text not null default 'not_sent',
  add column if not exists email_message_id text,
  add column if not exists email_sent_at timestamptz,
  add column if not exists email_delivered_at timestamptz,
  add column if not exists email_last_event_at timestamptz,
  add column if not exists email_error text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.seller_partner_invitations'::regclass
      and conname = 'seller_partner_invitations_email_status_check'
  ) then
    alter table public.seller_partner_invitations
      add constraint seller_partner_invitations_email_status_check
      check (email_status in (
        'not_sent','failed','accepted_by_provider','sent','delivered','opened','clicked',
        'deferred','soft_bounce','hard_bounce','blocked','spam','invalid','error'
      ));
  end if;
end;
$$;

create index if not exists seller_partner_invitations_email_message_id_idx
  on public.seller_partner_invitations (email_message_id)
  where email_message_id is not null;

comment on column public.seller_partner_invitations.email_status is
  'Brevo delivery lifecycle; accepted_by_provider is not the same as delivered.';
comment on column public.seller_partner_invitations.email_message_id is
  'Brevo message identifier used to verify delivery events without exposing the API key.';
comment on column public.seller_partner_invitations.email_error is
  'Sanitized delivery error/reason; must never contain API keys or message body content.';
