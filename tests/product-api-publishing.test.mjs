import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const migration = read("supabase/migrations/20261225183000_product_api_mcp_product_publishing.sql");
const catalogMigration = read("supabase/migrations/20261225230000_product_api_catalog_management.sql");
const oauthMigration = read("supabase/migrations/20261226210000_product_api_oauth_mcp_connections.sql");
const oauthDcrMigration = read("supabase/migrations/20261226213000_product_api_oauth_dcr_compatibility.sql");
const oauthClaudeAliasMigration = read("supabase/migrations/20261226214500_product_api_oauth_claude_client_aliases.sql");
const consentPage = read("site/oauth-consent.html");
const consentScript = read("site/oauth-consent.js");
const api = read("supabase/functions/valex-product-api/index.ts");
const moderator = read("supabase/functions/valex-auto-moderate/index.ts");
const dashboard = read("site/partner-dashboard.js");
const ambassador = read("site/account-programs.js");
const docs = read("docs/PRODUCT_INTELLIGENCE_API.md");
const migrationParser = read("scripts/parse_partner_migration.py");

test("API, catalog and OAuth migrations are included in PostgreSQL parser validation", () => {
  assert.match(migrationParser, /20261225183000_product_api_mcp_product_publishing\.sql/);
  assert.match(migrationParser, /20261225230000_product_api_catalog_management\.sql/);
  assert.match(migrationParser, /20261226210000_product_api_oauth_mcp_connections\.sql/);
  assert.match(migrationParser, /20261226213000_product_api_oauth_dcr_compatibility\.sql/);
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
  assert.match(catalogMigration, /products:read:delegated/);
  assert.match(catalogMigration, /valex_product_api_product_list/);
  assert.match(catalogMigration, /pagination/);
  assert.match(catalogMigration, /products:update/);
  assert.match(catalogMigration, /products:delete/);
  assert.match(catalogMigration, /media:delete/);
  assert.match(catalogMigration, /valex_product_api_key_create/);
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
  assert.match(moderator, /x-valex-api-key-id/);
  assert.match(moderator, /conflicting_api_credentials/);
  assert.match(moderator, /invalid_api_key_id/);
  assert.match(api, /moderationHeaders\["x-valex-api-key-id"\]=String\(key\.id\)/);
  assert.match(api, /if\(typeof key\.raw_key==="string"&&key\.raw_key\)/);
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
  assert.match(api, /key\.scopes\.includes\("mcp:products:read"\)/);
  assert.match(api, /valex_product_list/);
  assert.match(api, /valex_product_update/);
  assert.match(api, /valex_product_variant_update/);
  assert.match(api, /valex_product_delete/);
  assert.match(api, /const variantMatch=p\.match/);
  assert.match(api, /valex_product_remove_image/);
  assert.match(api, /products:read:delegated/);
  assert.match(api, /const shopProductsMatch=p\.match/);
  assert.match(api, /const updateMatch=p\.match/);
  assert.match(api, /const imageDeleteMatch=p\.match/);
});

test("MCP supports current stateless protocol plus legacy Streamable HTTP versions", () => {
  assert.match(api, /MCP_CURRENT="2026-07-28"/);
  assert.match(api, /MCP_LEGACY_VERSIONS=\["2025-03-26","2025-06-18","2025-11-25"\]/);
  assert.match(api, /server\/discover/);
  assert.match(api, /mcp-method/);
  assert.match(api, /mcp-name/);
  assert.match(api, /io\.modelcontextprotocol\/protocolVersion/);
  assert.match(api, /io\.modelcontextprotocol\/clientCapabilities/);
  assert.match(api, /-32020/);
  assert.match(api, /-32022/);
  assert.match(api, /resultType:"complete"/);
  assert.match(api, /cacheScope:"private"/);
  assert.match(api, /protocolVersion:negotiated/);
  assert.match(docs, /2026-07-28/);
  assert.match(docs, /2025-11-25/);
});

test("les ambassadeurs autorisés accèdent aux connexions sans exposer les identifiants de boutique", () => {
  assert.match(ambassador, /valex-ambassador-api-link/);
  assert.match(ambassador, /#\/espace-partenaires\/api/);
  assert.match(dashboard, /from\("influencer_shop_access"\)/);
  assert.match(dashboard, /x\.permissions\.some\(p => \["products\.read","products\.create","products\.update","products\.delete","media\.manage"\]\.includes\(p\)\)/);
  assert.doesNotMatch(dashboard, /Identifiant boutique\s*:/);
});

test("partner dashboard includes API and MCP key management", () => {
  assert.match(dashboard, /\["api","Connexions IA"\]/);
  assert.match(dashboard, /const updateLabel/);
  assert.match(dashboard, /const deleteLabel/);
  assert.match(dashboard, /const mediaDeleteLabel/);
  assert.match(dashboard, /selected\.push\("products:update"\)/);
  assert.match(dashboard, /selected\.push\("products:delete"\)/);
  assert.match(dashboard, /selected\.push\("media:delete"\)/);
  assert.match(dashboard, /S\.tab === "api"/);
  assert.match(docs, /valex_product_create/);
  assert.match(docs, /valex_product_add_image/);
  assert.match(docs, /valex_product_update/);
  assert.match(docs, /valex_product_variant_update/);
  assert.match(docs, /valex_product_list/);
  assert.match(docs, /\/v1\/shops\/\{shop_id\}\/products/);
  assert.match(docs, /valex_product_delete/);
  assert.match(docs, /valex_product_remove_image/);
});


test("product update is field-allowlisted and keeps publication and ownership fields protected", () => {
  assert.match(catalogMigration, /valex_product_api_product_update/);
  assert.match(catalogMigration, /v_allowed text\[\]/);
  assert.match(catalogMigration, /private\.influencer_shop_has_permission\(p\.shop_id,'products\.update'\)/);
  assert.match(api, /PATCH/);
});

test("product and photo deletion require separate scopes and preserve the last approved public image", () => {
  assert.match(catalogMigration, /valex_product_api_variant_update/);
  assert.match(catalogMigration, /public\.product_variants/);
  assert.match(catalogMigration, /valex_product_api_product_delete/);
  assert.match(catalogMigration, /valex_product_api_media_delete/);
  assert.match(catalogMigration, /'products:delete'=ANY\(k\.scopes\)/);
  assert.match(catalogMigration, /'media:delete'=ANY\(k\.scopes\)/);
  assert.match(catalogMigration, /Ajoutez et faites approuver une autre photo avant de supprimer la dernière image/);
  assert.match(api, /valex_product_delete/);
  assert.match(api, /valex_product_remove_image/);
});

test("delegated product reads are rechecked against live shop permissions", () => {
  assert.match(catalogMigration, /valex_product_api_product_read_authorize/);
  assert.match(catalogMigration, /private\.influencer_shop_has_permission\(p_shop_id,'products\.read'\)/);
  assert.match(api, /valex_product_api_product_read_authorize/);
});


test("product listing is paginated and respects public, owned and delegated read permissions", () => {
  assert.match(catalogMigration, /valex_product_api_product_list/);
  assert.match(catalogMigration, /v_all := v_owner OR/);
  assert.match(catalogMigration, /p.status::text='published'/);
  assert.match(api, /name:"valex_product_list"/);
  assert.match(api, /shopProductsMatch=p\.match/);
});


test("shop discovery exposes only authorized shops and scoped capabilities through REST and MCP", () => {
  assert.ok(catalogMigration.includes("valex_product_api_shop_list"));
  assert.ok(api.includes('name:"valex_shop_list"'));
  assert.ok(api.includes('if(p==="/v1/shops"&&r.method==="GET")'));
  assert.ok(api.includes('admin.rpc("valex_product_api_shop_list"'));
  assert.ok(docs.includes("valex_shop_list"));
});

test("MCP personal URLs and bearer-authenticated compatibility endpoint remain account-isolated", () => {
  assert.ok(api.includes("const personalMcpMatch=p.match(/^\\/mcp\\/([0-9a-f-]{36})$/i);"));
  assert.ok(api.includes("String(a.key.id).toLowerCase()!==personalMcpMatch[1].toLowerCase()"));
  assert.match(api, /personal_connection_mismatch/);
  assert.ok(api.includes('if(p==="/mcp"&&r.method==="POST"){'));
  assert.match(api, /keyAuth\(r,\[\"mcp:products:read\"/);
  assert.match(api, /WWW-Authenticate/);
  assert.match(api, /conflicting_api_keys/);
  assert.match(api, /isMcpEndpoint&&r\.method===\"GET\"/);
  assert.match(api, /\"Allow\":\"POST, OPTIONS\"/);
  assert.doesNotMatch(api, /personal_connection_required/);
  assert.match(dashboard, /personalMcpUrl\(k\.id\)/);
  assert.match(dashboard, /personalMcpUrl\(result\.metadata && result\.metadata\.id\)/);
  assert.match(dashboard, /Authorization: Bearer/);
  assert.doesNotMatch(dashboard, /API \+ \"\/mcp\"/);
  assert.match(docs, /\/mcp\/\{key_id\}/);
  assert.match(docs, /Authorization: Bearer vax_live_YOUR_KEY/);
  assert.match(docs, /every member must click/);
  assert.match(docs, /Compatibility API-key fallback/);
});

test("OAuth migration is included in PostgreSQL parser validation", () => {
  assert.match(migrationParser, /20261226210000_product_api_oauth_mcp_connections\.sql/);
  assert.match(oauthMigration, /CREATE OR REPLACE FUNCTION public\.valex_product_api_oauth_connection_activate/);
  assert.match(oauthMigration, /p_allow_create boolean/);
  assert.match(oauthMigration, /p_allow_publish boolean/);
  assert.match(oauthMigration, /auth\.oauth_authorizations/);
  assert.match(oauthMigration, /auth\.oauth_consents/);
  assert.match(oauthMigration, /REVOKE ALL ON FUNCTION public\.valex_product_api_oauth_key_lookup/);
  assert.match(oauthMigration, /'products\.read'=ANY\(a\.permissions\)/);
  assert.match(oauthMigration, /p_allow_publish AND NOT v_owner_shop/);
  assert.match(oauthMigration, /p_allow_publish AND NOT p_allow_create/);
  assert.match(oauthMigration, /regexp_split_to_array\(btrim\(v_auth\.scope\)/);
  assert.match(api, /if\(o&&o!==\"https:\/\/valexboutique\.store\"\)return fail/);
  assert.match(oauthMigration, /UPDATE auth\.oauth_consents/);
  assert.match(oauthMigration, /valex_product_api_key_revoke/);
  assert.match(oauthMigration, /'redirect_uri',a\.redirect_uri/);
  assert.match(oauthMigration, /'client_name',coalesce\(c\.client_name/);
  assert.ok(oauthDcrMigration.includes("ARRAY['email','offline_access']"));
  assert.ok(oauthDcrMigration.includes("c.client_type='public'"));
  assert.ok(oauthDcrMigration.includes("c.client_type='confidential'"));
  assert.ok(oauthDcrMigration.includes("client_secret_post','client_secret_basic"));
  assert.ok(oauthDcrMigration.includes("c.client_secret_hash IS NOT NULL"));
  assert.ok(oauthDcrMigration.includes("offline_access is accepted only for OAuth token refresh"));
  assert.ok(oauthClaudeAliasMigration.includes("CREATE OR REPLACE FUNCTION public.valex_product_api_oauth_key_lookup"));
  assert.ok(oauthClaudeAliasMigration.includes("requested.client_name='Claude'"));
  assert.ok(oauthClaudeAliasMigration.includes("requested.registration_type='dynamic'"));
  assert.ok(oauthClaudeAliasMigration.includes("requested.client_type='confidential'"));
  assert.ok(oauthClaudeAliasMigration.includes("requested.token_endpoint_auth_method='client_secret_post'"));
  assert.ok(oauthClaudeAliasMigration.includes("requested.redirect_uris='https://claude.ai/api/mcp/auth_callback'"));
  assert.ok(oauthClaudeAliasMigration.includes("requested_consent.revoked_at IS NULL"));
  assert.ok(oauthClaudeAliasMigration.includes("requested_consent.scopes IS NOT NULL"));
  assert.ok(oauthClaudeAliasMigration.includes("mapped_consent.scopes IS NOT NULL"));
  assert.ok(oauthClaudeAliasMigration.includes("ARRAY['email','offline_access']::text[]"));

  assert.ok(oauthClaudeAliasMigration.includes("mapped_consent.revoked_at IS NULL"));
  assert.ok(oauthClaudeAliasMigration.includes("mapped.redirect_uris=requested.redirect_uris"));
  assert.ok(oauthClaudeAliasMigration.includes("requested_consent.scopes IS NOT NULL"));
  assert.ok(oauthClaudeAliasMigration.includes("mapped_consent.scopes IS NOT NULL"));
  assert.ok(oauthClaudeAliasMigration.includes("k.revoked_at IS NULL"));
  assert.ok(oauthClaudeAliasMigration.includes("p_owner_id::text || ':oauth:claude'"));
  assert.ok(oauthClaudeAliasMigration.includes("ORDER BY (k.oauth_client_id=v_client.id) DESC,k.created_at DESC"));
  assert.ok(oauthClaudeAliasMigration.includes("oauth_client_id=v_client.id,"));
  assert.ok(oauthClaudeAliasMigration.includes("duplicate_client.redirect_uris='https://claude.ai/api/mcp/auth_callback'"));
  assert.ok(oauthClaudeAliasMigration.includes("SET revoked_at=now()"));
  assert.ok(oauthClaudeAliasMigration.includes("mapped_consent.user_id=k.owner_id"));












});

test("VAlex OAuth is the primary MCP authentication flow, with API keys retained only as fallback", () => {
  assert.match(api, /MCP_RESOURCE="https:\/\/valexboutique\.store\/api\/product\/mcp"/);
  assert.match(api, /MCP_RESOURCE_METADATA/);
  assert.match(api, /oauthChallenge/);
  assert.match(api, /scope="email"/);
  assert.match(api, /scopes_supported:\["email"\]/);
  assert.match(api, /authorization_servers:\[OAUTH_ISSUER\]/);
  assert.match(api, /oauthKeyAuth\(r,o\)/);
  assert.match(api, /valex_product_api_oauth_key_lookup/);
  assert.match(api, /valex_product_api_oauth_connection_activate/);
  assert.match(api, /valex_product_api_oauth_connection_status/);
  assert.match(api, /oauth_authorization_required/);
  assert.match(api, /claims\.client_id/);
  assert.match(api, /claims\.sub\|\|claims\.user_id/);
  assert.match(api, /GET.*oauth-protected-resource|oauth-protected-resource/);
  assert.ok(api.includes('if(p==="/mcp"&&r.method==="POST"){'));
});

test("OAuth consent page authenticates an existing VAlex user and never displays an API secret", () => {
  assert.match(consentPage, /name="referrer" content="no-referrer"/);
  assert.match(consentPage, /robots" content="noindex,nofollow"/);
  assert.match(consentPage, /allow-create/);
  assert.match(consentPage, /allow-publish/);
  assert.match(consentPage, /Autoriser cet assistant/);
  assert.match(consentPage, /Refuser l’accès/);
  assert.match(consentScript, /getAuthorizationDetails/);
  assert.match(consentScript, /approveAuthorization/);
  assert.match(consentScript, /denyAuthorization/);
  assert.match(consentScript, /signInWithPassword/);
  assert.match(consentScript, /authorization_id/);
  assert.match(consentScript, /maskAccountEmail/);
  assert.match(consentScript, /describeIdentityScopes/);
  assert.match(consentScript, /client-domain/);
  assert.match(consentPage, /Vérifier l’adresse de retour/);
  assert.doesNotMatch(consentScript, /requestedScope.*join\(", "\)/);
  assert.match(consentScript, /allow_create/);
  assert.match(consentScript, /allow_publish/);
  assert.match(consentScript, /redirectToAssistant/);
  assert.doesNotMatch(consentScript, /console\.log\([^)]*access_token|console\.log\([^)]*refresh_token|innerHTML/);
  assert.doesNotMatch(consentPage, /vax_live_[A-Za-z0-9_-]{40,}/);
});

test("OAuth dashboard route recommends the root MCP URL instead of a per-key API secret", () => {
  assert.match(dashboard, /const oauthMcpUrl = MCP_ORIGIN \+ "\/api\/product\/mcp"/);
  assert.match(dashboard, /Connexion OAuth — recommandée/);
  assert.match(dashboard, /sans copier de clé API/);
  assert.match(dashboard, /Clés API — compatibilité avancée/);
  assert.match(dashboard, /k\.auth_type === "oauth"/);
});

test("product integrations exclude private account, customer and finance fields", () => {
  const shopListStart = catalogMigration.indexOf("CREATE OR REPLACE FUNCTION public.valex_product_api_shop_list");
  const shopListEnd = catalogMigration.indexOf("$;", shopListStart);
  assert.ok(shopListStart >= 0 && shopListEnd > shopListStart);
  const shopList = catalogMigration.slice(shopListStart, shopListEnd);
  assert.match(shopList, /'shop_id',s\.id/);
  assert.doesNotMatch(shopList, /'owner_id'|'email'|'phone'|'address'|'wallet'|'bank'|'payment'|'customer/i);

  const lookupStart = api.indexOf("async function lookup(");
  const lookupEnd = api.indexOf("\nasync function keys(", lookupStart);
  assert.ok(lookupStart >= 0 && lookupEnd > lookupStart);
  const lookup = api.slice(lookupStart, lookupEnd);
  assert.match(lookup, /shop:\{name:shop\.name,slug:shop\.slug/);
  assert.doesNotMatch(lookup, /shop:\{[^}]*owner_id/);
  assert.doesNotMatch(lookup, /customer|wallet|bank_account|withdrawal|buyer_email|buyer_phone/i);
});

test("une clé du connecteur est créée sans limite de durée", () => {
  assert.match(dashboard, /request\("\/v1\/keys", "POST", \{[^}]*expires_in_days: null \}\)/);
  assert.doesNotMatch(dashboard, /"90 jours"|"180 jours"|expiry\.value/);
  assert.match(dashboard, /sans limite de durée, jusqu’à ce que vous la révoquiez/);
});

test("un accès inutilisé 90 jours déclenche un rappel, jamais une coupure", () => {
  const sql = read("supabase/migrations/20270102000000_connector_unused_key_reminder.sql");
  const emit = sql.slice(sql.indexOf("private.emit_unused_connector_reminders()"), sql.indexOf("-- « Garder »"));
  assert.match(emit, /interval '90 days'/);
  assert.match(emit, /'security_connector_unused'/);
  assert.match(emit, /on conflict \(dedupe_key\) do nothing/);
  assert.doesNotMatch(emit, /update private\.product_api_keys|revoked_at\s*=\s*now/i);
  assert.match(sql, /owner_id = v_me and revoked_at is null/);
  assert.match(dashboard, /rpc\("valex_connector_key_keep", \{ p_key_id: k\.id \}\)/);
});

test("le connecteur publie des vidéos avec les mêmes contrôles que le site", () => {
  const sql = read("supabase/migrations/20270102010000_connector_videos.sql");
  const video = read("supabase/functions/valex-connector-video/index.ts");
  const worker = read("site/_worker.js");
  for (const name of ["valex_video_post", "valex_video_list", "valex_video_retry"]) {
    assert.match(api, new RegExp(`name:"${name}"`));
    assert.match(api, new RegExp(`name==="${name}"&&k\\.scopes\\.includes\\("videos:publish"\\)`));
  }
  assert.match(sql, /consume_upload_quota\('video-post', v_owner, false\)/);
  assert.match(sql, /'role', 'authenticated'/);
  assert.match(sql, /c\.ticket_expires_at > now\(\)/);
  assert.match(sql, /revoke all on function public\.valex_product_api_video_create\([^)]*\) from public, anon, authenticated/);
  assert.match(video, /redirect: "manual"/);
  assert.match(video, /functions\/v1\/valex-auto-moderate/);
  assert.doesNotMatch(video, /moderation_status: *"published"/);
  // La clé de service ne part jamais vers le site : seulement le ticket limité à une vidéo.
  const upload = video.slice(video.indexOf('ORIGIN + "/api/media/video/upload"'), video.indexOf("body: bytes"));
  assert.match(upload, /"x-valex-video-ticket": ticket/);
  assert.doesNotMatch(upload, /SERVICE/);
  assert.match(worker, /const identity = await r2VideoIdentity\(request\);/);
  assert.match(worker, /return row && row\.id === id \? row : null;/);
  assert.match(consentScript, /allow_videos: byId\("allow-videos"\)\.checked/);
  assert.match(dashboard, /selected\.push\("videos:publish"\)/);
});

test("un lien privé permet d'envoyer une vidéo depuis le téléphone", () => {
  const sql = read("supabase/migrations/20270102020000_connector_video_links.sql");
  const page = read("site/envoi-video.html"), script = read("site/envoi-video.js");
  assert.match(api, /name:"valex_video_upload_link"/);
  assert.match(api, /envoi-video#"\+secret/);
  assert.match(api, /video-upload\\\/\(info\|start\|finish\)/);
  assert.match(sql, /interval '30 minutes'/);
  assert.match(sql, /l\.finished_at is not null or l\.expires_at <= now\(\)/);
  assert.match(sql, /valex_connector_video_ticket\(p_ticket\)->>'id'\) is distinct from l\.post_id::text/);
  for (const name of ["link_info(text)", "link_start(text,text,text)", "link_finish(text,text)"]) {
    assert.ok(sql.includes(`revoke all on function public.valex_connector_video_${name} from public, anon, authenticated`));
  }
  assert.match(page, /name="robots" content="noindex,nofollow"/);
  assert.match(page, /name="referrer" content="no-referrer"/);
  assert.doesNotMatch(script, /innerHTML|localStorage/);
});

test("les prix par 3 et par 12 marchent pour un produit sans taille ni couleur", () => {
  const sql = read("supabase/migrations/20270102030000_connector_lot_prices_simple_products.sql");
  assert.match(sql, /NOT p\.has_variants AND \(p_payload \? ''size''/);
  assert.match(sql, /l3>=u\*3 OR l12>=u\*12 OR l12>l3\*4/);
  assert.match(api, /Prix TOTAL de 3 pièces/);
});

test("seule une boutique inscrite dans les exceptions dépasse le quota de photos", () => {
  const sql = read("supabase/migrations/20270102130000_official_shop_photo_quota.sql");
  assert.match(sql, /WHERE x\.shop_id=p_shop\),pol\.max_images_per_day\)/);
  assert.match(sql, /revoke all on private\.storage_quota_exceptions from public, anon, authenticated/);
});
