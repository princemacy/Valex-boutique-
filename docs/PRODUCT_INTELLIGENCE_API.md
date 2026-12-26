# VAlex Product API and MCP

Every VAlex product receives a permanent numeric identifier of exactly ten digits. The identifier is public and stable; it is not an authentication secret.

## API base

`https://valexboutique.store/api/product`

## Authentication and key safety

Send the private key in the `x-valex-api-key` header. Keys are displayed only once, stored as SHA-256 hashes, revocable, optionally expiring, limited to five active keys per account and rate-limited to 60 requests per minute. Never put an API key in browser code, a mobile app, a public repository, a prompt, a screenshot or an ordinary chat.

Use one key per integration and grant only the operations that integration needs. The same key can be used with REST and remote MCP; the selected scopes apply to both interfaces. A key scope is only one layer of authorization: VAlex also checks the current owner, partner or Ambassador permissions for the exact shop on every write. A revoked shop permission blocks the next operation even if the key itself remains active.

## Read products

`GET /v1/products/{10-digit-code}`

- `products:read:public`: published products in approved public shops.
- `products:read:owned`: drafts and pending photos in shops owned by the key holder.
- `products:read:delegated`: products in shops where the key holder currently has the live `products.read` permission.

Private photo URLs are signed and expire after five minutes.

Example:

```bash
curl -H "x-valex-api-key: vax_live_YOUR_KEY" \\
  "https://valexboutique.store/api/product/v1/products/1234567890"
```

## List authorized shops

`GET /v1/shops`

Requires a product read or management scope. Returns only shops owned by the key holder or shops where a current seller/Ambassador agreement grants one of the matching product permissions. Each result contains a `shop_id` for authenticated API/MCP calls, the public shop name/slug, the live shop permissions and the effective capabilities available to this key in that shop. `shop_permissions` reports the current seller grants; `capabilities` reports the operations this key can actually perform. Personal contact details, account identifiers, payments and wallets are excluded.

The MCP tool `valex_shop_list` provides the same information without parameters. Use the returned `shop_id` with product-listing and product-creation tools; the API rechecks the live shop permissions on each action.

## List products in an authorized shop

`GET /v1/shops/{shop_id}/products`

Requires one of `products:read:public`, `products:read:owned` or `products:read:delegated`. Optional query parameters:

- `status`: `all`, `draft`, `published` or `suspended`.
- `q`: search title or ten-digit product code (maximum 120 characters).
- `limit`: 1–100, default 20.
- `offset`: 0–100000, default 0.

A public-read key sees only published products in approved, active shops. An owner key with `products:read:owned` can list its shop's drafts as well. A delegated key needs the live `products.read` permission; it sees the published catalog by default and can see records needed for create/update/delete work only when the corresponding key scope and live shop permission are also present. The response includes product IDs, codes, status, price, stock, variants and pagination totals.

Example:

```bash
curl -H "x-valex-api-key: vax_live_YOUR_KEY" \
  "https://valexboutique.store/api/product/v1/shops/SHOP_UUID/products?status=all&limit=20&offset=0"
```

## Create a product draft

`POST /v1/products`

Requires `products:create` or the legacy `mcp:products:write` scope. The `Idempotency-Key` header is required so a retry cannot silently create a duplicate.

Example:

```bash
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
  "https://valexboutique.store/api/product/v1/products"
```

The amount is in minor units: `125000` means `1,250.00 GDS`. The response contains `product_id`, `product_code` and `status: draft`. Unknown fields are rejected.

## Modify a product

`PATCH /v1/products/{product_id}`

Requires `products:update`. Only product fields are editable: title, description, category, condition, price, comparison price, stock, audience, occasions, age group, barcode, sale unit, pack size, minimum/maximum quantities, piece mode, included pieces, delivery scope/departments, product type, color label and search tags.

The endpoint never changes the product owner, shop, public code, status, publication timestamp, payment settings or shop financial data. Existing VAlex database validations still apply, including the language and publishing guards. When a product has variants, the API refuses a top-level price/stock edit rather than changing only one variant and leaving the others inconsistent; edit individual variants through the corresponding VAlex workflow.

For a product with variants, modify one variant directly:

`PATCH /v1/products/{product_id}/variants/{variant_id}`

The same `products:update` scope and live shop permission apply. Editable fields include size, color, price, stock, measures, color hex, and lot-of-3 / lot-of-12 prices. Variant identifiers must belong to the target product. Updating the default variant's price also updates the product's base price.

```bash
curl -X PATCH \
  -H "x-valex-api-key: vax_live_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"price_cents":159900,"stock":7}' \
  "https://valexboutique.store/api/product/v1/products/PRODUCT_UUID/variants/VARIANT_UUID"
```


Example:

```bash
curl -X PATCH \\
  -H "x-valex-api-key: vax_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"Nouvo tit","base_price_cents":145000,"stock":12}' \\
  "https://valexboutique.store/api/product/v1/products/PRODUCT_UUID"
```

## Delete a product

`DELETE /v1/products/{product_id}`

Requires `products:delete`. This is a permanent, destructive operation. It removes the product and its product-image records; related items such as favorites or product reviews follow the existing VAlex database foreign-key behavior. Order history keeps its order line, with the product reference detached where the database is configured to preserve it.

The API returns whether image-object cleanup completed. Do not run this operation unless the user has explicitly confirmed which product should be deleted.

## Add a product photo

`POST /v1/products/{product_id}/images`

Requires `media:upload` plus `products:create` for a new draft, or `products:update` for an existing editable product. The key holder must also have the current `media.manage` permission for a delegated shop. The legacy `mcp:products:write` scope remains accepted for backward compatibility.

Send the image bytes as the request body and set `Content-Type` to `image/jpeg`, `image/png` or `image/webp`. Each image is limited to 3 MB. The image is added to the product gallery, stored privately and passed through VAlex automatic media moderation. It becomes public only after approval. To replace an old photo, add the approved new photo first, then remove the old photo using the separate media-delete permission.

Example:

```bash
curl -X POST \\
  -H "x-valex-api-key: vax_live_YOUR_KEY" \\
  -H "Content-Type: image/jpeg" \\
  --data-binary @photo.jpg \\
  "https://valexboutique.store/api/product/v1/products/PRODUCT_UUID/images"
```

## Delete one product photo

`DELETE /v1/products/{product_id}/images/{image_id}`

Requires `media:delete` and `products:update`, plus the live `media.manage` permission for a delegated shop. VAlex refuses to remove the final approved image of a published product. The image object is removed from storage after its product-image reference is removed.

## Publish a product

`POST /v1/products/{product_id}/publish`

Requires `products:publish`. This scope can be issued only to an account that owns a VAlex shop. Delegated partners and Ambassadors can prepare and edit products only within the live shop permissions granted by the owner; they cannot publish on the owner's behalf. Publication still passes through VAlex database guards: the shop must be configured, active and approved, the description must meet VAlex's language rule, at least one photo must be approved, and shipping/price constraints must pass.

## Remote MCP — personal connection required

Each API key has its own MCP URL. The URL contains the key record's public UUID (`metadata.id` returned when the key is created); the UUID is an identifier, not a password.

Personal endpoint:

`POST /mcp/{key_id}`

The dashboard shows the exact URL for each active key:

`https://valexboutique.store/api/product/mcp/{key_id}`

Authentication is mandatory on every request:

`Authorization: Bearer vax_live_YOUR_KEY`

The server validates the API key, then verifies that the key's database ID exactly matches `{key_id}` in the URL. A valid key used with another key's URL is rejected. The URL alone grants no access. The old shared endpoint `POST /mcp` returns `410 personal_connection_required` and cannot be used as a shared connector. Each API key is bound to the VAlex account that created it, has independent scopes, expiry, rate limiting and revocation, and cannot act with another user's credentials.

### Connect Claude

1. In VAlex, sign in to the account that owns the shop (or the partner account that has been granted the required live shop permissions). Open **Espace partenaires → Connexions IA**.
2. Create a separate key for this Claude connection. Keep the key private; VAlex reveals it only once. Copy the personal MCP URL shown beside that key.
3. In Claude, open **Settings → Connectors → Add custom connector** and paste that personal URL.
4. Choose **API key** authentication. Send it as **Authorization: Bearer** and paste the VAlex key. Claude stores the credential for that connector and sends it in the request header; never put the key in the URL, a prompt, a public repository or a screenshot.
5. Give Claude only the product permissions it needs. Keep delete and publish permissions disabled unless that account owner deliberately needs them. For publication, the key must belong to the shop owner and VAlex still checks all product, image-moderation, shop and publishing rules.

Do not share one connector key between people. Each person must sign in to their own VAlex account and create their own key and personal URL. For a second AI tool, create a second key so it can be revoked independently.

**Claude Team / Enterprise warning:** Anthropic configures custom connectors at organization level on these plans. A fixed API key attached to an organization connector is shared by everyone who uses that connector. Do not register a personal VAlex key in a connector that other members can access. This API-key setup is intended for an individual Claude connector. For a Team/Enterprise organization, use it only when the organization can enforce per-person connector access; otherwise use a per-user OAuth integration before enabling the connector for the team.

### Protocol

The server supports MCP `2026-07-28`, stateless HTTP requests without a persistent session or prior `initialize` exchange. Clients call `server/discover`, then send each request in an independent POST.

Each modern request must include:

- `Accept: application/json, text/event-stream`
- `MCP-Protocol-Version: 2026-07-28`
- `Mcp-Method: server/discover`, `tools/list` or `tools/call`
- `Mcp-Name: tool_name` for `tools/call`
- In `params._meta`, `io.modelcontextprotocol/protocolVersion` and `io.modelcontextprotocol/clientCapabilities`.

The header protocol version must match the version in `params._meta`. Discovery and tool-list results are private to the key and use zero cache time because permissions can change by account. The server also remains compatible with historical protocol `2025-03-26` and its `initialize` exchange.

### Available MCP tools

Tools are exposed only when the API key has the matching scope:

- `valex_product_lookup`: look up public, owned or explicitly delegated products.
- `valex_shop_list`: list only the shops accessible to the key and the operations actually available in each shop.
- `valex_product_list`: list products in an authorized shop with status filtering, search and pagination.
- `valex_product_create`: create a draft in a shop where the key holder currently has `products.create`.
- `valex_product_update`: update allowlisted product fields where the key holder currently has `products.update`.
- `valex_product_variant_update`: update an individual variant's price, stock, color, size and measures with `products.update`.
- `valex_product_delete`: delete a product where the key holder currently has `products.delete`. This is destructive.
- `valex_product_add_image`: upload a JPEG/PNG/WebP image for automatic moderation.
- `valex_product_remove_image`: remove an approved product photo, while preserving at least one approved photo on a published product.
- `valex_product_publish`: publish a valid draft only when the key holder owns the shop and has `products:publish`.

For `valex_product_list`, pass `shop_id` and optionally `status`, `query`, `limit` and `offset`. For `valex_product_create`, pass `idempotency_key` (8–128 characters) with the product details. For `valex_product_update`, pass `product_id` and one or more allowlisted fields. For `valex_product_variant_update`, pass `product_id`, `variant_id` and one or more variant fields. For `valex_product_add_image`, pass `product_id`, `mime_type` and `image_base64`. For `valex_product_remove_image`, pass `product_id` and `image_id`.

## Permission scopes

| Scope | Capability |
|---|---|
| `products:read:public` | Read published products in public approved shops |
| `products:read:owned` | Read drafts and pending photos in the key holder's own shops |
| `products:read:delegated` | Read published catalog in shops where the live `products.read` right is granted; draft visibility also requires matching create/update/delete rights |
| `mcp:products:read` | Use product lookup through MCP |
| `products:create` | Create product drafts where `products.create` is currently granted |
| `products:update` | Modify allowlisted product fields where `products.update` is currently granted |
| `products:delete` | Delete products where `products.delete` is currently granted |
| `media:upload` | Add photos where the account has current `media.manage` permission |
| `media:delete` | Delete photos where the account has current `media.manage` permission |
| `mcp:products:write` | Legacy MCP create/photo-write scope, retained for existing keys |
| `products:publish` | Owner-only product publication through VAlex database validations |

Live shop permissions are checked at write time. Revoking a seller agreement or an Ambassador delegation blocks subsequent API/MCP operations. The API key never grants a partner more rights than the live shop agreement.

Keys do not grant access to another seller's wallet, payments, withdrawals, bank details, private customer information, account credentials, ownership transfer or security settings. Those capabilities are deliberately outside the product integration API.

## Key management

Key management requires a valid VAlex user access token:

- `GET /v1/keys`
- `POST /v1/keys` body: `{"label":"My AI","scopes":["products:read:public","mcp:products:read","products:update"],"expires_in_days":90}`
- `DELETE /v1/keys/{key-id}`

The maximum lifetime is 365 days. A null or omitted expiry creates a non-expiring key. Use a separate key for each integration.

## Errors

Common error codes include `invalid_api_key`, `insufficient_scope`, `rate_limit_exceeded`, `invalid_product_code`, `product_not_found`, `product_create_forbidden`, `product_update_forbidden`, `product_delete_forbidden`, `media_upload_failed`, `media_delete_forbidden`, `product_publish_forbidden` and `catalog_unavailable`.
