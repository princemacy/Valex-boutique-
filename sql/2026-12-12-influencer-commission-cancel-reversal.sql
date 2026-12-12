-- Reverse a partner/influencer commission if an already delivered order is later cancelled.
-- This changes only the commission ledger/debt, never payment or refund state.
CREATE OR REPLACE FUNCTION private.influencer_commission_order_cancel_reversal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_c public.influencer_commissions%rowtype;
  v_rev bigint;
  v_tx uuid;
BEGIN
  IF NEW.status::text <> 'cancelled' OR OLD.status::text = 'cancelled' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_c
  FROM public.influencer_commissions
  WHERE order_id = NEW.id
  FOR UPDATE;

  IF v_c.id IS NULL OR v_c.status IN ('cancelled','reversed') THEN
    RETURN NEW;
  END IF;

  v_rev := GREATEST(v_c.amount_cents - v_c.reversed_cents - v_c.offset_cents, 0);
  IF v_rev <= 0 THEN
    RETURN NEW;
  END IF;

  IF v_c.status = 'pending' THEN
    UPDATE public.influencer_commissions
    SET reversed_cents = reversed_cents + v_rev,
        status = 'cancelled',
        updated_at = now()
    WHERE id = v_c.id;
    RETURN NEW;
  END IF;

  BEGIN
    v_tx := public.ledger_post(
      'influencer-cancel-reversal:' || v_c.id::text,
      'refund',
      v_rev,
      jsonb_build_array(
        jsonb_build_object(
          'account_id', public.wallet_account_for(v_c.influencer_id),
          'bucket', 'available',
          'amount_cents', -v_rev
        ),
        jsonb_build_object(
          'account_id', CASE
            WHEN v_c.seller_partner_agreement_id IS NOT NULL
              THEN public.wallet_account_for(v_c.seller_id)
            ELSE public.platform_account('valex_referral_expense')
          END,
          'bucket', 'available',
          'amount_cents', v_rev
        )
      ),
      NEW.id,
      NULL,
      CASE
        WHEN v_c.seller_partner_agreement_id IS NOT NULL
          THEN 'Annulation de commande : reprise de commission partenaire'
        ELSE 'Annulation de commande : reprise de commission influenceur'
      END,
      NULL
    );

    UPDATE public.influencer_commissions
    SET reversed_cents = reversed_cents + v_rev,
        reversal_tx_id = v_tx,
        status = CASE
          WHEN reversed_cents + v_rev + offset_cents >= amount_cents THEN 'reversed'
          ELSE status
        END,
        updated_at = now()
    WHERE id = v_c.id;
  EXCEPTION WHEN OTHERS THEN
    IF v_c.seller_partner_agreement_id IS NOT NULL THEN
      INSERT INTO public.seller_partner_commission_debts(
        partner_id,seller_id,commission_id,amount_cents,outstanding_cents,reason
      ) VALUES (
        v_c.influencer_id,v_c.seller_id,v_c.id,v_rev,v_rev,'cancel_reversal'
      );
    ELSE
      INSERT INTO public.influencer_commission_debts(
        user_id,commission_id,amount_cents,outstanding_cents,reason
      ) VALUES (
        v_c.influencer_id,v_c.id,v_rev,v_rev,'cancel_reversal'
      );
    END IF;

    UPDATE public.influencer_commissions
    SET reversed_cents = reversed_cents + v_rev,
        status = CASE
          WHEN reversed_cents + v_rev + offset_cents >= amount_cents THEN 'reversed'
          ELSE status
        END,
        updated_at = now()
    WHERE id = v_c.id;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.influencer_commission_order_cancel_reversal() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS influencer_commission_order_cancel_reversal ON public.orders;
CREATE TRIGGER influencer_commission_order_cancel_reversal
AFTER UPDATE OF status ON public.orders
FOR EACH ROW
WHEN (NEW.status::text = 'cancelled' AND OLD.status::text IS DISTINCT FROM 'cancelled')
EXECUTE FUNCTION private.influencer_commission_order_cancel_reversal();
