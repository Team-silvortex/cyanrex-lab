ARG NODE_IMAGE=node:20
FROM ${NODE_IMAGE} AS deps
ARG NPM_REGISTRY=https://registry.npmjs.org
WORKDIR /app
COPY package.json package-lock.json ./
COPY vendor/lese/leselang-bridge-0.5.1.tgz ./vendor/lese/
COPY scripts ./scripts
RUN npm config set registry "$NPM_REGISTRY" && npm ci

ARG NODE_IMAGE=node:20
FROM ${NODE_IMAGE} AS builder
ARG NEXT_PUBLIC_ENGINE_URL=http://localhost:8080
ENV NEXT_PUBLIC_ENGINE_URL=${NEXT_PUBLIC_ENGINE_URL}
ENV CYANREX_NEXT_STANDALONE=1
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
COPY --from=deps /app/public/monaco ./public/monaco
RUN npm run build && rm -rf .next/cache

ARG NODE_IMAGE=node:20
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

EXPOSE 3000
CMD ["node", "server.js"]
