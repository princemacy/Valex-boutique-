# syntax=docker/dockerfile:1
# Build on the exact Elixir/OTP toolchain used by the CI.
FROM hexpm/elixir:1.18.4-erlang-27.3-alpine-3.20.6 AS build

RUN apk add --no-cache build-base git
WORKDIR /app
ENV MIX_ENV=prod LANG=C.UTF-8

RUN mix local.hex --force && mix local.rebar --force

COPY mix.exs mix.lock ./
RUN mix deps.get --only prod --check-locked

COPY lib ./lib
RUN mix release

# Keep the runtime image small; Cloudflare's lite instance has a 2 GB disk.
FROM alpine:3.20.6 AS runtime
RUN apk add --no-cache ca-certificates libstdc++ ncurses-libs openssl
WORKDIR /app

COPY --from=build /app/_build/prod/rel/valex_video_engine ./

ENV PORT=4000 \
    LANG=C.UTF-8 \
    ERL_FLAGS="+S 1:1 +SDcpu 1:1 +SDio 1"

EXPOSE 4000
CMD ["/app/bin/valex_video_engine", "start"]
