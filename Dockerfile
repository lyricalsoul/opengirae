FROM oven/bun:1.4.5 AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*

# the translations are always built here, from packages/i18n/texts
FROM base AS i18n
COPY scripts/installPkl.sh scripts/
RUN sh scripts/installPkl.sh /usr/local/bin
COPY package.json ./
COPY packages/i18n packages/i18n
RUN bun run i18n:build

FROM base AS deps
COPY package.json bun.lock ./
COPY packages/answerer/package.json packages/answerer/package.json
COPY packages/commandeer/package.json packages/commandeer/package.json
COPY packages/common/package.json packages/common/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/discord-inbounder/package.json packages/discord-inbounder/package.json
COPY packages/i18n/package.json packages/i18n/package.json
COPY packages/services/package.json packages/services/package.json
COPY packages/telegram-inbound/package.json packages/telegram-inbound/package.json
COPY packages/tests/package.json packages/tests/package.json

RUN mkdir -p website && echo '{"name":"website","private":true}' > website/package.json

RUN bun install

FROM base AS runtime
ENV NODE_ENV=production
ARG GIT_COMMIT_SHA
ARG GIT_COMMIT_MESSAGE
ENV GIT_COMMIT_SHA=${GIT_COMMIT_SHA}
ENV GIT_COMMIT_MESSAGE=${GIT_COMMIT_MESSAGE}
COPY --from=deps /app ./
COPY drizzle.config.ts tsconfig.json ./
COPY drizzle/ drizzle/
COPY scripts/ scripts/
COPY packages/ packages/
COPY --from=i18n /app/packages/i18n/generated packages/i18n/generated
COPY website/src/lib/server/db/ website/src/lib/server/db/

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://localhost:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["bun", "packages/commandeer/index.ts"]
