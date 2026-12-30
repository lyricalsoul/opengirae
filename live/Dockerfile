FROM elixir:1.20.4-otp-29-alpine AS base
WORKDIR /app
ENV MIX_ENV=prod

FROM base AS build
RUN mix local.hex --force && mix local.rebar --force
COPY mix.exs mix.lock ./
RUN mix deps.get --only prod && mix deps.compile
COPY config config
COPY lib lib
RUN mix release

FROM base AS runtime
COPY --from=build /app/_build/prod/rel/girae_live ./
USER nobody
# writes nothing: no crash dump, which would have the keys of everyone connected, and no console from outside
ENV ERL_CRASH_DUMP_BYTES=0 RELEASE_DISTRIBUTION=none RELEASE_TMP=/tmp HOME=/tmp
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD wget -qO /dev/null http://127.0.0.1:4000/health

CMD ["bin/girae_live", "start"]
