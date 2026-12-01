FROM node:22-alpine
WORKDIR /app
COPY public ./public
COPY server ./server
# Cache-bust local assets (Cloudflare caches js/css for hours): __V__ → build timestamp.
RUN V=$(date +%s) && find /app/public -type f \( -name "*.html" -o -name "*.js" -o -name "*.css" \) -exec sed -i "s/__V__/$V/g" {} + \
 && rm -rf /app/server/test
ENV NODE_ENV=production DATA_DIR=/data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
# Coolify injects PORT=80; the app always listens on 3000.
CMD ["sh", "-c", "PORT=3000 exec node server/server.mjs"]
