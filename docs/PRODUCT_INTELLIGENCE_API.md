# VAlex Product Intelligence API

Every VAlex product receives a permanent numeric identifier of exactly ten digits. The identifier is public and stable; it is not an authentication secret.

## Data returned
By default, a key with `products:read:public` can read only published, non-demo products in approved and active shops, with approved images. If the owner explicitly grants `products:read:owned`, that key can also read drafts and pending photos belonging to shops that owner controls; private photo URLs are signed and expire after five minutes. No key can read another seller’s drafts, owner credentials, customer data, orders, wallet/payment information or private seller data.

## API base
`https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api`

### REST
`GET /v1/products/{10-digit-code}`
Send the key using `x-valex-api-key` or a Bearer token.

```bash
curl -H "x-valex-api-key: vax_live_YOUR_KEY" \
 "https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api/v1/products/1234567890"
```

### MCP
Remote HTTP endpoint: `POST /mcp`
Tool: `valex_product_lookup`
Required argument: `product_code` (exactly ten digits).
Header: `x-valex-api-key: vax_live_YOUR_KEY`

For MCP clients that support remote HTTP servers, use:
- URL: `https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api/mcp`
- Header: `x-valex-api-key: vax_live_YOUR_KEY`

For AI clients without remote MCP support, use the REST endpoint through a trusted server-side integration. Never embed an API secret in public browser code, a mobile app bundle, a public repository, a shared prompt or a screenshot.

## Permissions and lifecycle
- `products:read:public`: public product lookup over REST.
- `products:read:owned`: access your own unpublished products and pending photos, only for shops you own. Pending images are returned as signed links that expire after five minutes.
- `mcp:products:read`: MCP product lookup.
- Maximum five active keys per owner.
- Keys are shown once, stored as SHA-256 hashes and revocable.
- Optional expiration from 1 to 365 days.
- Rate limit: 60 requests per minute per key.
- Each integration should use its own key.

Key management routes require a valid VAlex user access token:
- `GET /v1/keys`
- `POST /v1/keys` body: `{"label":"My AI","scopes":["products:read:public","mcp:products:read"],"expires_in_days":90}`
- `DELETE /v1/keys/{key-id}`

## Recommended AI workflow
1. Ask the seller for the ten-digit product code.
2. Call `valex_product_lookup` or the REST lookup.
3. Inspect product details, approved images and shop identity.
4. Propose multiple photo concepts aligned with the shop's visual identity.
5. Never invent product materials, brands, sizes, certifications, features or condition.
6. Preserve the source image; generated edits remain separate proposals until the seller approves them.

## Errors
`invalid_api_key`, `insufficient_scope`, `rate_limit_exceeded`, `invalid_product_code`, `product_not_found`, `catalog_unavailable`.
