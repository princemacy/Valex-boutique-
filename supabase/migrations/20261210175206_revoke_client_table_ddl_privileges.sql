-- Client roles never need PostgreSQL object-management privileges.
-- RLS does not govern TRUNCATE, so remove it explicitly from every exposed
-- public table. REFERENCES and TRIGGER are likewise not required by clients.
REVOKE TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public
  FROM anon, authenticated;

-- Prevent the same unnecessary privileges from returning on future tables
-- created by the postgres migration role.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER
  ON TABLES
  FROM anon, authenticated;
