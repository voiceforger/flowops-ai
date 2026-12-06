# FlowOps web app (Next.js standalone). Build context: repository root.
#   docker build -f web/Dockerfile .

FROM node:24-alpine AS deps
WORKDIR /app
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:24-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY web/ ./
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    MIGRATIONS_DIR=/app/db/migrations
RUN addgroup -S flowops && adduser -S flowops -G flowops
COPY --from=build --chown=flowops:flowops /app/.next/standalone ./
COPY --from=build --chown=flowops:flowops /app/.next/static ./.next/static
COPY --chown=flowops:flowops web/scripts ./scripts
COPY --chown=flowops:flowops db/migrations ./db/migrations
COPY --chmod=755 web/docker-entrypoint.sh /usr/local/bin/flowops-entrypoint
USER flowops
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/flowops-entrypoint"]
