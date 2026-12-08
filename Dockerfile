FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/

RUN npm ci

COPY shared shared
COPY server server
COPY client client

RUN npm --workspace=shared run build \
 && npm --workspace=server run build \
 && npm --workspace=client run build

FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3090
ENV DATA_DIR=/data

RUN apk add --no-cache su-exec

COPY package.json package-lock.json* ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/

RUN npm ci --omit=dev --workspace=shared --workspace=server --include-workspace-root

COPY --from=builder /app/shared/dist /app/shared/dist
COPY --from=builder /app/server/dist /app/server/dist
COPY --from=builder /app/client/dist /app/client/dist
COPY scripts/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
 && mkdir -p /data/uploads \
 && chown -R node:node /app /data

EXPOSE 3090

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3090/api/health || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "--no-warnings", "server/dist/index.js"]
