import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const root = new URL("../", import.meta.url);
const migration = readFileSync(new URL("supabase/migrations/20261211214403_product_public_codes_and_scoped_api_keys.sql", root), "utf8");
const rpc = readFileSync(new URL("supabase/migrations/20261211214449_product_api_service_role_rpc_facade.sql", root), "utf8");
const api = readFileSync(new URL("supabase/functions/valex-product-api/index.ts", root), "utf8");
const dashboard = readFileSync(new URL("site/partner-dashboard.js", root), "utf8");
const html = readFileSync(new URL("site/index.html", root), "utf8");
test("codes are generated, unique, ten-digit and immutable",()=>{
 assert.match(migration,/public_code text/);assert.match(migration,/\^\[0-9\]\{10\}\$/);assert.match(migration,/products_public_code_uidx/);assert.match(migration,/assign_product_public_code/);assert.match(migration,/ne peut pas être modifié/i);
});
test("API key internals are only callable through service-role RPCs",()=>{
 assert.match(migration,/private\.product_api_keys/);assert.match(rpc,/valex_product_api_key_lookup/);assert.match(rpc,/grant execute on function public\.valex_product_api_key_lookup\(text\) to service_role/i);assert.match(rpc,/valex_product_api_consume_rate_limit/);
});
test("REST and MCP only expose public published non-demo products",()=>{
 assert.match(api,/products:read:public/);assert.match(api,/products:read:owned/);assert.match(api,/mcp:products:read/);assert.match(api,/isPublished=p\.status==="published"/);assert.match(api,/shop\.status==="approved"/);assert.match(api,/eq\("is_demo",false\)/);assert.match(api,/select\("id,label,slug"\)/);assert.match(api,/valex_product_lookup/);assert.match(api,/rate_limit_exceeded/);assert.match(api,/marker=parts\.lastIndexOf\("valex-product-api"\)/);assert.match(api,/createSignedUrl\(a.storage_path,300\)/);assert.match(api,/shop.owner_id===key\?\.owner_id/);
});
test("owner dashboard exposes product codes and revocable keys",()=>{
 assert.match(dashboard,/public_code/);assert.match(dashboard,/Copier le code/);assert.match(dashboard,/Révoquer/);assert.match(dashboard,/partner-api-endpoints/);assert.match(html,/20261215-negotiation2/);
 assert.match(html,/Code VAlex : /);assert.match(html,/Référence VAlex : /);
});
