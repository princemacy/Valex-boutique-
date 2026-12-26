from pathlib import Path
from pglast import parse_sql

migrations = [
    Path("supabase/migrations/20261206102149_seller_partner_contracts_wallet.sql"),
    Path("supabase/migrations/20261206103940_partner_dashboard_rpc.sql"),
    Path("supabase/migrations/20261211104409_seller_partner_permissions_and_context.sql"),
    Path("supabase/migrations/20261211120731_seller_partner_permission_dependencies.sql"),
    Path("supabase/migrations/20261211121220_seller_partner_shop_review_submission.sql"),
    Path("supabase/migrations/20261211135000_seller_partner_email_delivery_tracking.sql"),
    Path("supabase/migrations/20261213122419_seller_partner_directory_and_requests.sql"),
    Path("supabase/migrations/20261213122456_enable_rls_for_private_partner_directory_tables.sql"),
    Path("supabase/migrations/20261215003533_partner_commission_negotiation.sql"),
    Path("supabase/migrations/20261215005600_partner_negotiation_event_audit_integrity.sql"),
    Path("supabase/migrations/20261216225500_partner_commission_range_2_25.sql"),
    Path("sql/2026-12-16-ambassador-program-end-to-end.sql"),
    Path("sql/2026-12-17-ambassador-application-details.sql"),
    Path("sql/2026-12-17-ambassador-seller-selected-commission-2-25.sql"),
    Path("sql/2026-12-18-ambassador-ai-review.sql"),
    Path("sql/2026-12-18-ambassador-application-rules-v2.sql"),
    Path("supabase/migrations/20261226003000_ambassador_access_management_pwa.sql"),
    Path("supabase/migrations/20261225183000_product_api_mcp_product_publishing.sql"),
    Path("supabase/migrations/20261225230000_product_api_catalog_management.sql"),
    Path("supabase/migrations/20261226210000_product_api_oauth_mcp_connections.sql"),
    Path("supabase/migrations/20261226213000_product_api_oauth_dcr_compatibility.sql"),
    Path("supabase/migrations/20261226214500_product_api_oauth_claude_client_aliases.sql"),
]
for migration in migrations:
    statements = parse_sql(migration.read_text(encoding="utf-8"))
    print(f"PostgreSQL parser accepted {len(statements)} top-level statements in {migration}.")
print("Note: PL/pgSQL function bodies are string literals to the SQL parser; runtime semantics require the disposable PostgreSQL smoke test.")
