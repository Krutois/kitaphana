FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run db:generate && node scripts/prepare-reader.mjs

FROM dependencies AS development
ENV NODE_ENV=development
EXPOSE 3000
CMD ["node", "scripts/docker-dev.mjs"]

FROM dependencies AS builder
RUN npm run build

FROM dependencies AS import-worker
ENV NODE_ENV=production
USER node
CMD ["node", "--import", "tsx", "scripts/import-worker.ts", "--watch"]

FROM node:24-bookworm-slim AS production
WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
