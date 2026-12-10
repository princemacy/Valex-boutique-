-- Preserve the exact ownership/visibility rules while evaluating auth.uid()
-- once per statement instead of once per row.
DROP POLICY IF EXISTS buyer_wallet_topups_read_own ON public.buyer_wallet_topups;
CREATE POLICY buyer_wallet_topups_read_own ON public.buyer_wallet_topups
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS buyer_wallet_transactions_read_own ON public.buyer_wallet_transactions;
CREATE POLICY buyer_wallet_transactions_read_own ON public.buyer_wallet_transactions
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS buyer_wallet_transfers_read_participant ON public.buyer_wallet_transfers;
CREATE POLICY buyer_wallet_transfers_read_participant ON public.buyer_wallet_transfers
  FOR SELECT TO authenticated USING (
    (SELECT auth.uid()) = sender_id OR (SELECT auth.uid()) = recipient_id
  );

DROP POLICY IF EXISTS "buyer reads own withdrawal requests" ON public.buyer_wallet_withdrawals;
CREATE POLICY "buyer reads own withdrawal requests" ON public.buyer_wallet_withdrawals
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS buyer_wallet_read_own ON public.buyer_wallets;
CREATE POLICY buyer_wallet_read_own ON public.buyer_wallets
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS participations_read ON public.challenge_participations;
CREATE POLICY participations_read ON public.challenge_participations
  FOR SELECT TO authenticated USING (
    creator_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.influencer_challenges c
      WHERE c.id = challenge_participations.challenge_id
        AND c.seller_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS challenges_read ON public.influencer_challenges;
CREATE POLICY challenges_read ON public.influencer_challenges
  FOR SELECT TO authenticated USING (
    status = 'open' OR seller_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS tiktok_account_read ON public.tiktok_accounts;
CREATE POLICY tiktok_account_read ON public.tiktok_accounts
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
