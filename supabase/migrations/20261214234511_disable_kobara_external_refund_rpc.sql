-- Disable every service-role entry point that could claim or finalize
-- outbound Kobara refund payouts. VAlex refunds are processed internally
-- through the VAlex wallet/ledger workflow only.
revoke execute on function public.kobara_refund_claim(integer)
  from public, anon, authenticated, service_role;

revoke execute on function public.kobara_refund_result(uuid, integer, text, text, bigint, bigint, bigint, text, text)
  from public, anon, authenticated, service_role;
