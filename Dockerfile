# syntax=docker/dockerfile:1

FROM node:22.14-slim AS builder
WORKDIR /app

# Install all dependencies (including build tooling) reproducibly
COPY package.json package-lock.json ./
RUN npm ci

# Copy application source and build frontend (dist/) + backend (dist-server/) separately
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22.14-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

# Copy built artifacts owned by root:node with read-only permissions (least privilege)
COPY --from=builder --chown=root:node /app/package.json ./
COPY --from=builder --chown=root:node /app/node_modules ./node_modules
COPY --from=builder --chown=root:node /app/dist ./dist
COPY --from=builder --chown=root:node /app/dist-server ./dist-server
COPY --from=builder --chown=root:node /app/*.jpeg ./

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist-server/server.cjs"]
