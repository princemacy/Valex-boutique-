# VAlex — SECURITY DEFINER audit (2026-12-10)

## Scope and result

Live Supabase project: `amigpgmtbyfobbcjlave`.

The audit inspected all `SECURITY DEFINER` functions in the exposed `public` schema, their effective EXECUTE privileges, function definitions, search paths, admin RPC gates, and RLS policy references.

Snapshot:
- 311 public `SECURITY DEFINER` functions.
- 311/311 pin a function-level `search_path`; none are missing it.
- 25 are executable by `anon`.
- 214 are executable by `authenticated`.
- 44 are `admin_*` SECURITY DEFINER functions.
- 44/44 admin functions are not executable by `anon`.
- 43 admin functions callable by `authenticated` check `is_admin()` or `require_role(...)`.
- `admin_ai_provider_secret_set(text,text)` is service-role-only; it is not executable by anon or authenticated.
- Among authenticated SECURITY DEFINER mutators, the only two that do not match the simple static auth/role guard scan are `count_view(uuid)` and `staff_confirm_mfa(uuid)`. The former is a public, rate-limited aggregate view counter; the latter calls `is_owner()` before writing and requires a verified MFA factor.

## Interpretation of Supabase Advisor warnings

The Advisor findings (public/anon and authenticated EXECUTE) are not equivalent to confirmed vulnerabilities. Many RPCs are deliberately used by the storefront or by RLS predicates. Examples include public catalogue aggregates, profile display, view counting, ownership predicates and `is_admin()` returning false for anonymous requests.

The 214 authenticated EXECUTE grants also include application RPCs whose bodies perform row ownership, role, staff permission or MFA checks. Revoking all of them would break the marketplace and is not a safe remediation.

The admin authorization model is centralized: `is_admin()` checks the current user role, blocked state and AAL2. Admin RPCs use that gate or `require_role(..., true)`. The AI provider secret setter is narrower and available only to `service_role`.

## Items deliberately not changed

- No blanket revoke of EXECUTE from anon/authenticated: it would break RLS predicates and public storefront RPCs.
- No blanket conversion to SECURITY INVOKER: several functions intentionally need to evaluate protected tables while returning only approved public data or enforcing custom ownership logic.
- No search_path rewrite: all 311 already have a pinned search_path.
- No change to the provider-secret setter: it is already service-role-only.

## Remaining action

Supabase Auth Advisor still reports leaked-password protection disabled. This is an Auth project setting, not a PostgreSQL grant. The connected Supabase tools in this session expose database migrations, SQL and Edge Functions but not the Auth password-security settings endpoint. Enable **Leaked password protection** in Supabase Dashboard → Authentication → Settings → Password Security, then rerun the Security Advisor. Supabase documents this setting and its HaveIBeenPwned check at https://supabase.com/docs/guides/auth/password-security.

## Regression guard

`supabase/tests/security_definer_audit.sql` checks:
1. every public SECURITY DEFINER function pins search_path;
2. no admin SECURITY DEFINER RPC is callable by anon;
3. every authenticated admin RPC uses the central admin/role guard;
4. AI provider secret setter remains service-role-only;
5. public view counter retains rate limiting;
6. staff MFA confirmation remains owner-gated.

Run with `supabase test db`.
