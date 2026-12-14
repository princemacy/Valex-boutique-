-- Retire the legacy Kobara outbound-refund admin queue.
-- VAlex refunds are internal wallet/ledger operations only.
revoke execute on function public.admin_kobara_refunds_list()
  from public, anon, authenticated, service_role;

revoke execute on function public.admin_kobara_refund_reconcile(uuid, text, bigint, bigint, bigint, text)
  from public, anon, authenticated, service_role;
