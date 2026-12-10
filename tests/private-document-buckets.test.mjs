import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261210112338_private_document_bucket_limits.sql", import.meta.url), "utf8");

test("identity and courier document buckets stay private and enforce the existing 10 MiB quota", () => {
  assert.match(migration, /public = false/);
  assert.match(migration, /file_size_limit = 10485760/);
  assert.match(migration, /allowed_mime_types = ARRAY\['image\/jpeg','image\/png','image\/webp','application\/pdf'\]/);
  assert.match(migration, /WHERE id IN \('id-docs','courier-docs'\)/);
});
