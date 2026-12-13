alter table private.seller_partner_directory_settings enable row level security;
alter table private.seller_partner_requests enable row level security;
revoke all on private.seller_partner_directory_settings from public, anon, authenticated;
revoke all on private.seller_partner_requests from public, anon, authenticated;