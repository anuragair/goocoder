# ─── Build Stage ────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json ./
RUN npm install --production

COPY src ./src

# ─── Production Stage ───────────────────────
FROM node:20-alpine

RUN addgroup -g 1001 -S repobrain && \
    adduser -S repobrain -u 1001

WORKDIR /app

COPY --from=builder --chown=repobrain:repobrain /app .

USER repobrain

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:5000/api/health || exit 1

CMD ["node", "src/index.js"]
