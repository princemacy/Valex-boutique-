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

## Remote MCP — OAuth 2.1 (recommended)

VAlex exposes one stable remote MCP endpoint:

`https://valexboutique.store/api/product/mcp`

For Claude and any other MCP client that supports OAuth 2.1 with PKCE, connect with this URL and choose **OAuth**. Do not paste a VAlex API key into the connector. The client discovers VAlex's protected-resource metadata, discovers the Supabase authorization server, and starts an authorization-code flow with PKCE.

### OAuth discovery

- MCP resource: `https://valexboutique.store/api/product/mcp`
- Protected-resource metadata: `https://valexboutique.store/.well-known/oauth-protected-resource/api/product/mcp`
- Authorization-server issuer and OAuth discovery URL: read dynamically from the protected-resource metadata and the OAuth discovery document; do not hard-code an internal service hostname.
- VAlex authorization UI: `https://valexboutique.store/oauth/consent`

Claude may keep using a token issued to an older dynamic client ID while reconnecting. VAlex accepts that token only when the requested client has its own active Supabase consent and matches the exact same-user Claude DCR fingerprint (`https://claude.ai/api/mcp/auth_callback`, confidential `client_secret_post`). It resolves the token to the single current VAlex permission mapping, so revocation remains centralized and no duplicate API-key records are created. Other applications and redirect URIs are never included. The MCP resource advertises `email` as its only identity/data scope and does not request `openid`, so no OIDC ID token is required. Claude may also request `offline_access` for OAuth refresh-token lifecycle; VAlex accepts that scope without granting additional user data. Supabase issues access and refresh tokens for the authorization-code flow; refresh-token exchange is handled by the OAuth client. VAlex validates access tokens with Supabase Auth and verifies the issuer, authenticated role, user subject and OAuth client ID.

### Supabase project setup (required once)

The OAuth Server setting is a Supabase Auth project setting, not a SQL migration. In the Supabase Dashboard for project **VAlex**:

1. Open **Authentication → OAuth Server** and enable **OAuth 2.1 Server**.
2. Set **Authorization Path** to `/oauth/consent`.
3. Enable **Dynamic Client Registration** so Claude can register its OAuth client automatically. Claude registers as a confidential client using `client_secret_post`; Supabase validates the client secret at its token endpoint. VAlex accepts that supported confidential-client method as well as public clients using `none`, without reading or storing Claude's client secret. The user must still approve every connection on the VAlex consent page.
4. Under **Authentication → URL Configuration**, confirm the **Site URL** is `https://valexboutique.store`.

Supabase documents the OAuth Server toggle, authorization path, discovery endpoints and dynamic registration setting. Dynamic registration is needed for Claude's automatic-registration option; without it, a client must be registered separately and the connector must be configured with that client ID.

### Connect Claude

For an individual Claude account:

1. Open **Settings → Connectors**.
2. Select **+ Add → Add custom connector**.
3. Paste exactly: `https://valexboutique.store/api/product/mcp`
4. Continue. When Claude detects OAuth, select **OAuth → Automatic registration (DCR)**.
5. Add the connector.
6. Select **Connect**. Claude should redirect to VAlex.
7. Sign in using your own VAlex account. Review the application name and the requested access, then choose whether to authorize draft creation/photos and, separately, publication in your own shops.
8. Approve or refuse. After approval, VAlex redirects Claude back to complete the OAuth flow.

Claude's current connector instructions explicitly support OAuth with Claude's OAuth client (CIMD), automatic registration (DCR), or a separately registered client; the VAlex setup is designed for **Automatic registration (DCR)**. Claude's callback URL is managed through DCR, so the normal setup does not require you to create a client ID or paste a client secret. <https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp>

For a Team or Enterprise workspace, the organization owner can add the connector once, but every member must click **Connect** and authorize their own VAlex account. Do not configure a personal VAlex API key as a fixed organization-wide credential.

### Permissions and revocation

Each OAuth client/user pair maps to a separate VAlex authorization record. The raw internal key value is generated only in memory; VAlex stores only its SHA-256 hash in the existing private key table. It is never returned to Claude, rendered in the dashboard or exposed to the user.

The consent page separates permissions:

- Product/shop read is restricted to public data and shops the user owns or is actively authorized to access. Delegated product read requires the live `products.read` permission.
- Draft creation and photo upload are optional and require the user's explicit consent and the account's existing shop permissions.
- Publishing is a separate opt-in and is restricted to shops owned by the authenticated user. Publishing requires draft-creation permission.
- Product update and deletion remain disabled for OAuth connections.
- Customer personal data, private orders, wallet, payments, withdrawals and bank data are not exposed through these MCP tools.

The server verifies the Supabase access token and the active OAuth client/consent mapping for every MCP request. It applies the existing per-connection rate limit, rechecks live shop permissions in the product functions, and rejects expired or revoked connections. Revoke the connection from **Espace partenaires → Connexions IA**. VAlex revokes both its internal permission mapping and the matching Supabase OAuth consent, so refresh-token use cannot restore access. Disconnecting in Claude also removes the connector from that Claude account.

### MCP transport and protocol versions

The VAlex endpoint uses remote Streamable HTTP over HTTPS. It supports protocol revisions `2026-07-28`, `2025-11-25`, `2025-06-18` and `2025-03-26`. Requests are sent as HTTP POST to the MCP URL; clients negotiate the protocol revision using the standard initialization flow or the version metadata required by the current stateless revision. OAuth and API-key credentials are sent in the HTTP `Authorization` header, never in the URL.

### Compatibility API-key fallback

The older per-key endpoint remains available only for MCP clients that cannot perform OAuth:

`https://valexboutique.store/api/product/mcp/{key_id}`

It requires that key's matching private credential on every request:

`Authorization: Bearer vax_live_YOUR_KEY`

The former base path `https://valexboutique.store/api/product/mcp` also accepts a valid per-user API key for backward compatibility. The URL is not a credential; requests without a valid key or OAuth access token receive HTTP 401 with a standard Bearer challenge. Key-based connections are independently hashed, rate-limited, scoped and revocable. Never place an API key in a URL, query parameter, prompt, screenshot, browser source or public repository.

### Other AI clients and model providers

The MCP server is model-independent. It works with an AI application or agent runtime that supports remote MCP over Streamable HTTP and OAuth 2.1 with PKCE (or, for compatibility, custom Bearer headers). The model itself does not connect to VAlex; the host application or runtime performs OAuth and forwards the access token.

An API-based model runtime may use the same OAuth discovery and token-exchange flow if its SDK supports remote MCP and OAuth. A runtime that supports only a static API-key header can use the compatibility API-key endpoint. A model interface that exposes neither remote MCP nor OAuth/custom headers cannot be connected by URL alone.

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
- `valex_product_hide` (`products:update`, shop owner only): Returns a published product to draft without deleting it; publish puts it back on sale.
- `valex_product_source_set` (`products:update`, shop owner only): Stores the private purchase link, seller, variant, weight and USD cost of an imported product.
- `valex_product_source_list` (`products:update`, shop owner only): Lists imported products with cost, status, units sold and last check date, oldest check first.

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

## Videos through MCP

Requires `videos:publish`, granted separately on the consent page or when creating a key.

- `valex_video_post`: posts a general video, or a product video when `product_id` is set. VAlex downloads `video_url` (direct public HTTPS link, MP4/WebM/MOV, 30 MB maximum), runs the same automatic review as the site, then publishes it only if accepted. `idempotency_key` is required.
- `valex_video_list`: lists the account's videos with status, review reason, views and link.
- `valex_video_retry`: restarts a review interrupted by a technical failure. It never changes an existing decision.
- `valex_video_upload_link`: returns a private, single-use page (30 minutes) where the account holder picks a video stored on their phone. Same limits and automatic review.
