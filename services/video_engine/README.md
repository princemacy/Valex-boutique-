# VAlex Video Engine (Elixir / OTP)

Optional BEAM service for batching video view events. The service runs up to
eight supervised Supabase RPC tasks concurrently per batch. Supabase remains
the source of truth: count_content_view verifies public visibility, applies
rate limits, and performs daily deduplication.

## Runtime boundary

The public VAlex application remains on Cloudflare Workers Static Assets.
The Worker proxies POST /api/video/views/batch only when VIDEO_ENGINE_URL and
VIDEO_ENGINE_SECRET are configured. Otherwise the browser transparently falls
back to its existing authenticated Supabase RPC calls. This change does not
provision an additional service or add an automatic hosting bill.

## Environment

- PORT: listening port (default 4000).
- VIDEO_ENGINE_SECRET: at least 32 random characters; used only Worker-to-engine.
- SUPABASE_URL: existing VAlex Supabase project URL.
- SUPABASE_ANON_KEY: public anon key only; never use a service-role key.

The Worker validates a supplied user session with Supabase before forwarding
the bearer token to this private service. Elixir never logs the token. Requests
without a user token use the anon key and visitor UUID, preserving anonymous
public-view counting. The bearer token is carried only between the authenticated
Worker and the secret-protected engine over HTTPS.

## Run locally

1. Install Elixir 1.18 and Erlang/OTP 27.
2. From services/video_engine run mix deps.get and mix test.
3. Set the environment variables above and run mix run --no-halt.

The endpoint accepts at most 20 events, supervises at most eight tasks at once,
and times out an individual RPC after five seconds. Failed items are returned
to the browser for safe fallback through Supabase. The existing database
deduplication makes retries idempotent.
