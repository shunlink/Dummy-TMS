# ---- deps ----
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci

# ---- builder ----
FROM node:20-alpine AS builder
# Prisma needs OpenSSL at generate time (Alpine otherwise picks openssl-1.1.x and breaks at runtime).
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# NEXT_PUBLIC_* are inlined into the client bundle during `next build` (runtime env alone is not enough).
# Production: set false in .env.production + docker-compose build args (hides Bidding in admin sidebar).
ARG NEXT_PUBLIC_BIDDING_ADMIN_UI_ENABLED=false
ENV NEXT_PUBLIC_BIDDING_ADMIN_UI_ENABLED=$NEXT_PUBLIC_BIDDING_ADMIN_UI_ENABLED
ARG NEXT_PUBLIC_BIDDING_PUSHER_KEY=
ENV NEXT_PUBLIC_BIDDING_PUSHER_KEY=$NEXT_PUBLIC_BIDDING_PUSHER_KEY
ARG NEXT_PUBLIC_BIDDING_PUSHER_CLUSTER=ap2
ENV NEXT_PUBLIC_BIDDING_PUSHER_CLUSTER=$NEXT_PUBLIC_BIDDING_PUSHER_CLUSTER
ARG NEXT_PUBLIC_BIDDING_SERVICE_URL=
ENV NEXT_PUBLIC_BIDDING_SERVICE_URL=$NEXT_PUBLIC_BIDDING_SERVICE_URL
ARG NEXT_PUBLIC_UPLOADCARE_PUBLIC_KEY=
ENV NEXT_PUBLIC_UPLOADCARE_PUBLIC_KEY=$NEXT_PUBLIC_UPLOADCARE_PUBLIC_KEY
# Drop retired sources that may linger on the VPS after overlay deploys (see scripts/deploy-stale-paths.txt).
RUN rm -f "src/app/(dashboard)/bidding-management/BiddingDashboard.tsx"
RUN npx prisma generate
# Do not comment out — runner stage copies /app/.next from this step.
RUN npm run build

# ---- runner ----
FROM node:20-alpine AS runner
# Chromium for LR/invoice PDF (puppeteer-core); not installed on bare Alpine by default.
RUN apk add --no-cache \
    openssl \
    libc6-compat \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont \
 && CHROME_BIN="$(command -v chromium-browser || command -v chromium)" \
 && test -n "$CHROME_BIN" \
 && ln -sf "$CHROME_BIN" /usr/local/bin/tms-chromium
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV CHROME_PATH=/usr/local/bin/tms-chromium

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.js ./next.config.js
# Email worker (BullMQ + Resend) — same image as app
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/src/lib ./src/lib
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/tsconfig.worker.json ./tsconfig.worker.json
COPY --from=builder /app/src/test/server-only-stub.ts ./src/test/server-only-stub.ts

EXPOSE 3000

# Apply migrations, then start. Seed manually once if needed:
#   docker compose exec app npm run db:seed
CMD ["sh", "-c", "npx prisma migrate deploy && npm run start"]
