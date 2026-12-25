import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const migration = read("supabase/migrations/20261225183000_product_api_mcp_product_publishing.sql");
const api = read("supabase/functions/valex-product-api/index.ts");
const moderator = read("supabase/functions/valex-auto-moderate/index.ts");
const dashboard = read("site/partner-dashboard.js");
const ambassador = read("site/account-programs.js");
const docs = read("docs/PRODUCT_INTELLIGENCE_API.md");
const migrationParser = read("scripts/parse_partner_migration.py");

test("the new API/MCP migration is included in PostgreSQL parser validation", () => {
  assert.match(migrationParser, /20261225183000_product_api_mcp_product_publishing\.sql/);
});

test("product API keys are scoped, hashed, revocable and idempotent", () => {
  assert.match(migration, /product_api_keys_scopes_check/);
  assert.match(migration, /'products:create'/);
  assert.match(migration, /'media:upload'/);
  assert.match(migration, /'mcp:products:write'/);
  assert.match(migration, /'products:publish'/);
  assert.match(migration, /private\.product_api_idempotency/);
  assert.match(migration, /p_idempotency_key/);
  assert.match(migration, /md5\(p_shop_id::text \|\| ':' \|\| p_payload::text\)/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.valex_product_api_product_create/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.valex_product_api_product_create[\s\S]*TO service_role/);
});

test("draft creation re-checks live shop permissions and never inserts a public product", () => {
  assert.match(migration, /private\.influencer_shop_has_permission\(p_shop_id,'products\.create'\)/);
  assert.match(migration, /VALUES \([\s\S]*'draft'/);
  assert.match(migration, /'status','draft'/);
  assert.match(migration, /owner_approval_required/);
  assert.match(migration, /SET status='published'/);
  assert.match(migration, /NOT public\.owns_shop\(p\.shop_id\)/);
});

test("photo uploads use private staging, seller permissions and approved moderation", () => {
  assert.match(migration, /public\.storage_claim\(\s*p\.shop_id,p\.id,'media-staging'/);
  assert.match(migration, /public\.storage_attach_product/);
  assert.match(migration, /public\.storage_set_publish_bucket\(p_asset_id,'product-images'\)/);
  assert.match(migration, /private\.influencer_shop_has_permission\(a\.shop_id,'media\.manage'\)/);
  assert.match(api, /MAX_PRODUCT_IMAGE_BYTES=3\*1024\*1024/);
  assert.match(api, /readBounded\(r,MAX_PRODUCT_IMAGE_BYTES\)/);
  assert.match(api, /valex-auto-moderate/);
  assert.match(api, /moderation\?\.published!==true/);
  assert.match(api, /status:"quarantined"/);
});

test("moderation accepts only an internal service call with a valid scoped product key", () => {
  assert.match(moderator, /const internalApiCall = token === serviceKey/);
  assert.match(moderator, /valex_product_api_key_lookup/);
  assert.match(moderator, /valex_product_api_media_authorize/);
  const recheck = moderator.indexOf("valex_product_api_media_authorize", moderator.indexOf("const decision = evaluated.result"));
  const promote = moderator.indexOf("admin.storage.from(asset.bucket).move", recheck);
  assert.ok(recheck >= 0 && promote > recheck, "delegated permission must be rechecked before public media promotion");
  assert.match(moderator, /api_media_permission_revoked/);
  assert.match(moderator, /api_key_cannot_moderate_video_posts/);
});

test("REST and MCP expose draft creation, photo moderation and owner-only publication", () => {
  assert.match(api, /p==="\/v1\/products"&&r\.method==="POST"/);
  assert.match(api, /const imageMatch=p\.match/);
  assert.match(api, /const publishMatch=p\.match/);
  assert.match(api, /valex_product_create/);
  assert.match(api, /valex_product_add_image/);
  assert.match(api, /valex_product_publish/);
  assert.match(api, /mcp:products:write/);
  assert.match(api, /products:publish/);
  assert.match(api, /"mcp:products:write"\]\.includes\(x\)/);
  assert.match(api, /key\.scopes\.includes\("mcp:products:read"\)/);
});

test("MCP supports stateless 2026-07-28 discovery, mandatory metadata headers and legacy compatibility", () => {
  assert.match(api, /MCP_CURRENT="2026-07-28"/);
  assert.match(api, /MCP_LEGACY="2025-03-26"/);
  assert.match(api, /server\/discover/);
  assert.match(api, /mcp-method/);
  assert.match(api, /mcp-name/);
  assert.match(api, /io\.modelcontextprotocol\/protocolVersion/);
  assert.match(api, /io\.modelcontextprotocol\/clientCapabilities/);
  assert.match(api, /-32020/);
  assert.match(api, /-32022/);
  assert.match(api, /resultType:"complete"/);
  assert.match(api, /cacheScope:"private"/);
  assert.match(api, /protocolVersion:MCP_LEGACY/);
  assert.match(docs, /2026-07-28/);
  assert.match(docs, /server\\?\/discover|server\/discover/);
});

test("les ambassadeurs autorisés accèdent aux connexions sans exposer les identifiants de boutique", () => {
  assert.match(ambassador, /valex-ambassador-api-link/);
  assert.match(ambassador, /#\/espace-partenaires\/api/);
  assert.match(dashboard, /from\("influencer_shop_access"\)/);
  assert.match(dashboard, /x\.permissions\.includes\("products\.create"\)/);
  assert.match(dashboard, /x\.permissions\.includes\("media\.manage"\)/);
  assert.doesNotMatch(dashboard, /Identifiant boutique\s*:/);
});

test("partner dashboard includes API and MCP key management", () => {
  assert.match(dashboard, /\["api","Connexions IA"\]/);
  assert.match(dashboard, /const writeLabel/);
  assert.match(dashboard, /const publishLabel/);
  assert.match(dashboard, /selected\.push\("products:create","media:upload","mcp:products:write"\)/);
  assert.match(dashboard, /S\.tab === "api"/);
  assert.match(docs, /valex_product_create/);
  assert.match(docs, /valex_product_add_image/);
});
