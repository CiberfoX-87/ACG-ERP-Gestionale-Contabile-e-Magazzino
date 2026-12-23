# syntax=docker/dockerfile:1
# Immagine Docker multi-stage rinforzata per ACG ERP Server (Node.js 22 + Vault Post-Quantistico)

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* bun.lock* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

COPY tsconfig.json vite.config.ts index.html metadata.json ./
COPY src ./src
COPY server.ts ./
COPY config ./config

RUN npm run build \
  && npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist-server/server.mjs \
  && npm prune --omit=dev

FROM node:22-alpine AS runtime
LABEL org.opencontainers.image.title="ACG ERP Server" \
      org.opencontainers.image.description="Client/Server ERP Contabile Italiano (NIS2, GDPR, Quantum-Ready ML-KEM-768/ML-DSA-65)" \
      org.opencontainers.image.licenses="Apache-2.0"

WORKDIR /app

RUN addgroup -S -g 10001 acg \
  && adduser -S -u 10001 -G acg acg \
  && mkdir -p /app/data /app/data/csv-uploads /app/config \
  && chown -R acg:acg /app

COPY --from=builder --chown=acg:acg /app/package.json ./package.json
COPY --from=builder --chown=acg:acg /app/node_modules ./node_modules
COPY --from=builder --chown=acg:acg /app/dist ./dist
COPY --from=builder --chown=acg:acg /app/dist-server ./dist-server
COPY --from=builder --chown=acg:acg /app/config/admin.config.example.json ./config/admin.config.example.json

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/crypto/status').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

USER acg

CMD ["node", "dist-server/server.mjs"]
