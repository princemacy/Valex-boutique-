from pathlib import Path
from pglast import parse_sql

migration = Path("supabase/migrations/20261206102149_seller_partner_contracts_wallet.sql")
statements = parse_sql(migration.read_text(encoding="utf-8"))
print(f"PostgreSQL parser accepted {len(statements)} top-level statements in {migration}.")
print("Note: PL/pgSQL function bodies are string literals to the SQL parser; runtime semantics require a database integration environment.")
