# VAlex Product API and MCP

Every VAlex product receives a permanent numeric identifier of exactly ten digits. The identifier is public and stable; it is not an authentication secret.

## API base

\`https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api\`

## Authentication and key safety

Send the private key in the \`x-valex-api-key\` header. Keys are displayed only once, stored as SHA-256 hashes, revocable, optionally expiring, limited to five active keys per account and rate-limited to 60 requests per minute. Never put an API key in browser code, a mobile app, a public repository, a prompt, a screenshot or an ordinary chat.

Each integration should have its own key. Revoke a key immediately when its use is no longer required.

## Read products

\`GET /v1/products/{10-digit-code}\`

A key with \`products:read:public\` can read only published, non-demo products in approved and active shops, with approved images. A key with \`products:read:owned\` can also read unpublished products and pending photos in shops owned by the key's account. Private photo URLs are signed and expire after five minutes.

Example:

\`\`\`bash
curl -H "x-valex-api-key: vax_live_YOUR_KEY" \\
  "https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api/v1/products/1234567890"
\`\`\`

## Create a product draft

\`POST /v1/products\`

Requires \`products:create\` or \`mcp:products:write\`. The \`Idempotency-Key\` header is required so a retry cannot silently create a duplicate.

Example:

\`\`\`bash
curl -X POST \\
  -H "x-valex-api-key: vax_live_YOUR_KEY" \\
  -H "Idempotency-Key: import-20261225-product-001" \\
  -H "Content-Type: application/json" \\
  -d '{
    "shop_id": "SHOP_UUID",
    "title": "Non pwodwi a",
    "description": "Deskripsyon an dwe ekri an kreyòl ayisyen.",
    "category_id": "CATEGORY_UUID",
    "base_price_cents": 125000,
    "stock": 8,
    "condition": "Neuf sans étiquette",
    "product_type": "physical",
    "sell_unit": "piece",
    "minimum_order_quantity": 1,
    "piece_mode": "single",
    "delivery_scope": "all"
  }' \\
  "https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api/v1/products"
\`\`\`

The amount is in minor units: \`125000\` means \`1,250.00 GDS\`. The response contains \`product_id\`, \`product_code\` and \`status: draft\`.

Allowed optional fields include \`audience\`, \`occasions\`, \`age_group\`, \`kid_gender\`, \`plus_size\`, \`barcode\`, \`units_per_pack\`, \`max_per_buyer\`, \`included_pieces\`, \`delivery_departments\`, \`color_label\` and \`search_tags\`. Unknown fields are rejected.

## Add a product photo

\`POST /v1/products/{product_id}/images\`

Requires \`products:create\` and \`media:upload\`, or \`mcp:products:write\`. Send the image bytes as the request body and set \`Content-Type\` to \`image/jpeg\`, \`image/png\` or \`image/webp\`. Each image is limited to 3 MB.

The backend creates a private media record, uploads to the private staging bucket, attaches it to the product, and runs the VAlex automatic media moderation. The image is added to the product gallery only after approval. A quarantined or rejected photo is never made public, and the product remains a draft.

Example:

\`\`\`bash
curl -X POST \\
  -H "x-valex-api-key: vax_live_YOUR_KEY" \\
  -H "Content-Type: image/jpeg" \\
  --data-binary @photo.jpg \\
  "https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api/v1/products/PRODUCT_UUID/images"
\`\`\`

## Publish a product

\`POST /v1/products/{product_id}/publish\`

Requires \`products:publish\`. This scope can be issued only to an account that owns a VAlex shop. The owner publication operation still passes through the existing database guards: the shop must be configured and approved, the description must meet VAlex's language rule, at least one photo must be approved, and shipping/price constraints must pass.

An ambassador or partner can create a draft only in a shop where a live seller permission grants both product creation and media management. Delegated users cannot grant themselves rights, access payments or wallet information, or publish on behalf of the owner. The shop owner retains the final publication decision.

## Remote MCP

Endpoint: \`POST /mcp\`

URL for MCP clients that support remote HTTP servers:

\`https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api/mcp\`

Header d'authentification :

\`x-valex-api-key: vax_live_YOUR_KEY\`

### Protocole actuel

Le serveur prend en charge MCP \`2026-07-28\`, sans session persistante ni échange préalable \`initialize\`. Le client appelle \`server/discover\`, puis envoie chaque requête dans un POST indépendant.

Chaque requête moderne doit comporter :

- \`Accept: application/json, text/event-stream\`
- \`MCP-Protocol-Version: 2026-07-28\`
- \`Mcp-Method: server/discover\`, \`tools/list\` ou \`tools/call\`
- \`Mcp-Name: nom_de_l_outil\` pour \`tools/call\`
- Dans \`params._meta\`, \`io.modelcontextprotocol/protocolVersion\` et \`io.modelcontextprotocol/clientCapabilities\`.

La version dans l'en-tête doit correspondre à celle de \`params._meta\`. Les réponses modernes incluent \`resultType\`. Les résultats de découverte et de liste d'outils sont privés à la clé et ont un délai de cache nul, car les autorisations changent selon le compte. Le serveur conserve aussi la compatibilité avec les clients utilisant le protocole historique \`2025-03-26\` et l'échange \`initialize\`.

Tools are shown according to the key's scopes:

- \`valex_product_lookup\` — find a public product by its ten-digit code (\`mcp:products:read\`).
- \`valex_product_create\` — create a product draft in an authorized shop (\`mcp:products:write\`).
- \`valex_product_add_image\` — submit a base64 JPEG/PNG/WebP photo, maximum 3 MB, for moderation (\`mcp:products:write\`).
- \`valex_product_publish\` — publish only when the key also has \`products:publish\`; this is limited to shops owned by the key holder.

For \`valex_product_create\`, pass \`idempotency_key\` (8–128 characters) with the product details. For \`valex_product_add_image\`, pass \`product_id\`, \`mime_type\`, and \`image_base64\`.

## Permissions and lifecycle

- \`products:read:public\`: published products in approved public shops.
- \`products:read:owned\`: drafts and pending media in the key holder's own shops.
- \`mcp:products:read\`: MCP product lookup.
- \`products:create\`: create drafts in shops owned by the key holder or shops where an active agreement grants \`products.create\`.
- \`media:upload\`: upload photos where the account has the live \`media.manage\` permission.
- \`mcp:products:write\`: MCP product draft creation and moderated photo upload.
- \`products:publish\`: owner-only publication through VAlex's database validations.

Live permissions are checked at write time. Revoking a seller agreement or a delegated access immediately blocks subsequent API/MCP operations. Keys do not grant access to another seller's customer data, orders, wallet, payment details, credentials or private account data.

## Key management

Key management requires a valid VAlex user access token:

- \`GET /v1/keys\`
- \`POST /v1/keys\` body: \`{"label":"My AI","scopes":["products:read:public","mcp:products:read"],"expires_in_days":90}\`
- \`DELETE /v1/keys/{key-id}\`

The maximum lifetime is 365 days. A null or omitted expiry creates a non-expiring key. Use a separate key for each integration.

## Errors

Common error codes include \`invalid_api_key\`, \`insufficient_scope\`, \`rate_limit_exceeded\`, \`invalid_product_code\`, \`product_not_found\`, \`product_create_forbidden\`, \`media_upload_failed\`, \`product_publish_forbidden\` and \`catalog_unavailable\`.
