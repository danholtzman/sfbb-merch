# Node.js October 2026 security release; builds are explicitly Linux/ARM64.
FROM node:24.22.1-bookworm-slim AS base
ARG RELEASE_COMMIT=unversioned
LABEL org.opencontainers.image.revision=$RELEASE_COMMIT
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN groupadd --gid 10001 sfbb && useradd --uid 10001 --gid sfbb --no-create-home sfbb && mkdir /data && chown sfbb:sfbb /data

FROM base AS dependencies
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS build
COPY . .
RUN npm run build

FROM dependencies AS production-dependencies
# Prisma's optional peer can remain in npm's pruned graph. The generated
# client uses @prisma/client/runtime; only the maintenance image needs the CLI.
RUN npm prune --omit=dev --omit=peer && rm -rf node_modules/prisma node_modules/.bin/prisma

# The maintenance image needs only Prisma's CLI, better-sqlite3, @next/env and
# Python (backup.py runs in it), plus OpenSSL (via ca-certificates) so Prisma
# finds its schema engine. Production pruning keeps Prisma, which the
# lockfile marks devOptional; Next, React and Sharp are web-only and removed.
# Leaving out the compilers and test tooling keeps the release archive small.
FROM dependencies AS migration-dependencies
RUN npm prune --omit=dev \
  && rm -rf node_modules/next node_modules/@next/swc-* node_modules/sharp node_modules/@img node_modules/react node_modules/react-dom \
  && test -f node_modules/prisma/build/index.js && test -d node_modules/better-sqlite3/build && test -d node_modules/@next/env

# Invoke this target only for private migration jobs, never as the web server.
FROM base AS migration
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --chown=10001:10001 package.json ./
COPY --from=migration-dependencies --chown=10001:10001 /app/node_modules ./node_modules
COPY --chown=10001:10001 prisma.config.ts ./
COPY --chown=10001:10001 prisma ./prisma
COPY --chown=10001:10001 scripts/migrate.mjs scripts/cleanup-assets.mjs ./scripts/
COPY --from=build --chown=10001:10001 /app/src/generated/prisma ./src/generated/prisma
USER 10001:10001
CMD ["node", "scripts/migrate.mjs"]

FROM base AS runtime
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
# Layers are ordered from least to most often changed. A release that only
# changes app code reuses the node_modules and Prisma client layers, so the Pi
# already has them and only the small layers below them are new.
# Native modules are rebuilt for Linux; migration CLI stays in the separate migration target.
COPY --from=production-dependencies --chown=10001:10001 /app/node_modules ./node_modules
COPY --from=build --chown=10001:10001 /app/src/generated/prisma ./src/generated/prisma
# The standalone server's traced node_modules are a subset of the same install,
# so copying it on top changes no file the dependency layer already holds.
COPY --from=build --chown=10001:10001 /app/.next/standalone ./
COPY --from=build --chown=10001:10001 /app/public ./public
COPY --from=build --chown=10001:10001 /app/.next/static ./.next/static
USER 10001:10001
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
