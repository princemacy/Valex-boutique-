# VAlex — audit SECURITY DEFINER / RPC (2026-12-10)

## Scope

Project: `amigpgmtbyfobbcjlave`  
Repository: `princemacy/Valex-boutique-`  
This audit addresses the Supabase Security Advisor warnings for SECURITY DEFINER functions exposed through the public Data API.

## Important interpretation

A SECURITY DEFINER function is not automatically vulnerable merely because it is executable by `anon` or `authenticated`. The actual question is whether the function is intended to be callable by that role and whether its body constrains the caller and returned data. Supabase documents the need to revoke broad EXECUTE grants, but also supports narrowly scoped SECURITY DEFINER helpers for RLS and server-side operations.

## Changes applied

Migration `20261210135108_restrict_anon_exec_on_internal_security_definer_helpers` temporarily revoked anonymous EXECUTE from five helpers. Review of `pg_policies` showed these helpers are called by policies whose target role is `PUBLIC`, so anonymous requests must be able to execute them for RLS evaluation. A test under `SET ROLE anon` showed the helpers return safe empty results, not privileged data.

The grants were therefore restored in the follow-up migration:
`20261210135246_restore_anon_rls_helper_execution_after_policy_review`.

The five helpers are:
- `public.can_see_order(uuid)`
- `public.is_admin()`
- `public.my_relay()`
- `public.owns_product(uuid)`
- `public.owns_shop(uuid)`

For an anonymous caller, verified outputs were:
- `is_admin() = false`
- `owns_shop(NULL) = false`
- `owns_product(NULL) = false`
- `can_see_order(NULL) = false`
- `my_relay() = NULL`

## Verification results

- All 44 `admin_*` SECURITY DEFINER functions were checked for execute privileges and guard patterns.
- 0 admin functions are executable by `anon`.
- 43 admin functions are executable by `authenticated`; all 43 contain an explicit authentication/authorization guard pattern (`auth.uid`, `is_admin`, `require_role`, `has_role`, or `current_staff_role`).
- 1 admin function is not exposed to `authenticated`; it remains service-role only.
- 311 SECURITY DEFINER functions in `public` have a pinned `search_path`.
- No public SECURITY DEFINER function was found without a pinned `search_path`, and none placed `pg_temp` before another schema.
- `anon` and `authenticated` do not have CREATE privilege on schema `public`, reducing search-path object-shadowing risk.
- The five RLS helper functions were executed as `anon` in a rolled-back SQL transaction and returned safe false/null values.

## Remaining Advisor warnings — intentional surface, not blanket-cleared

The latest Security Advisor still reports:
- 25 SECURITY DEFINER functions executable by `anon`.
- 214 SECURITY DEFINER functions executable by `authenticated`.
- 23 RLS-enabled tables without policies (many are private/internal tables intentionally inaccessible through direct RLS).
- Leaked-password protection disabled.

The 25 anonymous RPCs include public storefront functions, telemetry/feedback endpoints, public profile and product/shop metrics, order lookup by payment code, and the five RLS helpers above. Removing EXECUTE indiscriminately would break storefront reads, RLS policy evaluation, or public order lookup. Each must be classified against actual application use before any further grant change.

The authenticated findings include normal user RPCs and admin RPCs. Admin RPCs were statically checked for guards; this does not replace runtime testing of every individual user-owned RPC with multiple account roles.

## Not completed

- The project default-privilege ACL for functions created by `supabase_admin` still includes `anon` and `authenticated`. Attempting to change it through the current database role failed with permission denied. This requires an owner-level migration/session or explicit grants on each future RPC.
- The full 214-function authenticated surface has not yet had a per-function runtime authorization matrix test.
- The Security Advisor warnings have not been suppressed; public RPCs were intentionally retained where required.
- GitHub Actions triggered by the migration commits reported failures, but their log blobs were unavailable from the GitHub connector during this audit. Do not treat CI as passed.

## Operational rule

Do not run blanket statements such as `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated`. The current RLS policies contain PUBLIC-role references to several helper functions. Any future reduction must first split those policies into public-read and authenticated-owner/admin policies, update function grants, and test anonymous storefront access and authenticated owner/admin access.
