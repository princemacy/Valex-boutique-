-- PostgreSQL 17 adds MAINTAIN as a table privilege (VACUUM/ANALYZE
-- maintenance operations). Client API roles do not need it.
REVOKE MAINTAIN
  ON ALL TABLES IN SCHEMA public
  FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE MAINTAIN
  ON TABLES
  FROM anon, authenticated;
