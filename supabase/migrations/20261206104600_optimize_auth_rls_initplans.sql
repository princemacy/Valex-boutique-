-- VAlex performance cleanup: evaluate auth.uid() once per statement in RLS policies.
-- Semantics are unchanged; only the stable auth expression is wrapped in a scalar SELECT.
ALTER POLICY follows_delete_own ON public.follows
  USING (user_id = (SELECT auth.uid()));
ALTER POLICY follows_insert_buyer_only ON public.follows
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND NOT EXISTS (SELECT 1 FROM public.shops own_shop WHERE own_shop.owner_id = (SELECT auth.uid()))
    AND EXISTS (
      SELECT 1 FROM public.shops followed_shop
      WHERE followed_shop.id = follows.shop_id
        AND followed_shop.is_active
        AND followed_shop.status::text = 'approved'
    )
  );
ALTER POLICY follows_select_own ON public.follows
  USING (user_id = (SELECT auth.uid()));
ALTER POLICY seller_partner_agreements_read_participants ON public.seller_partner_agreements
  USING (seller_id = (SELECT auth.uid()) OR partner_id = (SELECT auth.uid()));
ALTER POLICY seller_partner_invites_read_participants ON public.seller_partner_invitations
  USING (seller_id = (SELECT auth.uid()) OR accepted_by = (SELECT auth.uid()));
