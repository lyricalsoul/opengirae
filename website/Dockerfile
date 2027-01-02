
FROM oven/bun:1.4.5 AS base
WORKDIR /app

# the translations are always built here, from packages/i18n/texts
FROM base AS i18n
COPY scripts/installPkl.sh scripts/
RUN sh scripts/installPkl.sh /usr/local/bin
COPY package.json ./
COPY packages/i18n packages/i18n
RUN bun run i18n:build

FROM base AS deps
COPY package.json bun.lock ./
COPY packages/database/package.json packages/database/package.json
COPY packages/common/package.json packages/common/package.json
COPY packages/tests/package.json packages/tests/package.json
COPY packages/answerer/package.json packages/answerer/package.json
COPY packages/commandeer/package.json packages/commandeer/package.json
COPY packages/i18n/package.json packages/i18n/package.json
COPY packages/services/package.json packages/services/package.json
COPY website/package.json website/package.json

RUN bun install

FROM deps AS build
COPY packages/database packages/database
COPY packages/common packages/common
COPY --from=i18n /app/packages/i18n packages/i18n
COPY website website
# each error says the version it came from
ARG GIT_COMMIT_SHA
ENV GIT_COMMIT_SHA=$GIT_COMMIT_SHA
RUN bun run --cwd website build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/node_modules node_modules

COPY --from=build /app/website/node_modules website/node_modules
COPY --from=build /app/packages/database packages/database
COPY --from=build /app/packages/common packages/common
COPY --from=build /app/website/build website/build
COPY website/package.json website/package.json

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["bun", "website/build/index.js"]
