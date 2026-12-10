-- Guard events contain user and conversation identifiers. Restrict reads to
-- administrators whose public.is_admin() check requires AAL2.
DROP POLICY IF EXISTS ai_guard_events_admin_read ON public.ai_guard_events;
CREATE POLICY ai_guard_events_admin_read
  ON public.ai_guard_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());
