# syntax=docker/dockerfile:1

FROM node:22-slim AS builder
WORKDIR /app

# Install all dependencies (including build tooling) reproducibly
COPY package.json package-lock.json ./
RUN npm ci

# Copy application source and build frontend + server bundle
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

# Copy runtime manifest, production dependencies, built assets, and root cover images
COPY --from=builder --chown=node:node /app/package.json ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/*.jpeg ./

USER node
EXPOSE 8080

CMD ["node", "dist/server.cjs"]
