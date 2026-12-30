FROM oven/bun:1-alpine AS builder

WORKDIR /app

COPY app/package.json app/bun.lock ./
RUN bun install --frozen-lockfile

COPY app/ ./
RUN bun run build

FROM nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD wget -qO- http://127.0.0.1/health || exit 1
