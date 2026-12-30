# VAlex request and upload rate limits

This change adds layered limits without replacing the existing Cloudflare leaked-credential rule or existing shop media quotas.

## Edge limits

The Cloudflare Worker applies approximate per-client-IP limits per Cloudflare location:
- Site requests: 1,200 per 60 seconds.
- Worker API routes: 300 per 60 seconds.
- R2 upload routes: 30 per 60 seconds.

These counters are an early burst control at the Valex Worker. They do not sit in front of direct requests to the Supabase project hostname.

## Database write-RPC budgets

The aggregate database budgets apply only to non-service-role write RPCs that already call `private.take_limit`:
- Authenticated user: 120/minute, 900/hour, 3,000/day.
- Client IP: 900/minute, 6,000/hour, 20,000/day.

Existing per-operation limits remain in place. Service-role automations are excluded from the new aggregate counters.

## Upload quotas

The database enforces per-user and (for direct Storage uploads) per-IP counters atomically:
- Chat media and message attachments: 12/minute, 50/hour, 100/day per user.
- Chat status: 3/minute, 10/hour, 30/day.
- Support attachments: 3/minute, 10/hour, 30/day.
- Identity and courier documents: 2/minute, 6/hour, 20/day.
- Profile avatars: 3/minute, 10/hour, 20/day.
- Relay photos: 8/minute, 30/hour, 100/day.
- Challenge evidence: 3/minute, 10/hour, 20/day.
- User video posts: 2/minute, 8/hour, 20/day.
- Product/shop image uploads through private staging: 10/minute, 40/hour, 80/day.
- Product video uploads through R2 staging, plus legacy direct product-video uploads: 4/minute, 12/hour, 30/day.

Global upload cap: 25/minute, 100/hour, 200/day per user. Direct Storage uploads also share a generous IP ceiling of 300/minute, 1,800/hour, 5,000/day to avoid over-restricting shared household/mobile-carrier connections.

The existing per-shop limits remain unchanged: 20 images/day, 3 videos/day, 1 GiB per shop, and existing per-file size limits. Direct staged image/video Storage uploads and legacy direct product-video uploads require a matching reservation and consume their quota on the actual object write. Worker-to-R2 product videos consume the same authenticated per-user quota. Missing Cloudflare rate-limit bindings cause API routes to fail closed rather than silently bypassing limits.

## Important scope boundary

Supabase's browser SDK still calls the project's `supabase.co` REST/Storage APIs directly. The Cloudflare Worker rate-limit bindings therefore protect requests that reach Valex's Worker, not every direct read-only Supabase SELECT. The database aggregate budgets protect only write RPCs already using `private.take_limit`, while Storage RLS and the media reservation trigger protect upload writes. A future full API gateway migration would be needed to put every read-only API request behind a single edge limiter.

## Deployment order

1. Apply the SQL migration first.
2. Deploy the updated Worker and `wrangler.toml` bindings.
3. Run the automated test suite and verify a legitimate upload and a deliberately over-limit test account.
4. Confirm Cloudflare rate-limiter bindings are active before treating the edge limits as live.
