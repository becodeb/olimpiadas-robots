#!/bin/bash
# Builds deploy/Dockerfile with the app code embedded (base64 tarball), because this
# project has no git remote: Coolify builds straight from this Dockerfile.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p deploy
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Only committed code is deployed (never half-written work in the tree).
ref="${1:-HEAD}"
git archive --format=tar "$ref" public server | tar x -C "$tmp"
rm -rf "$tmp/server/test"
tar czf "$tmp/app.tgz" -C "$tmp" public server
base64 -w 60000 "$tmp/app.tgz" > "$tmp/app.b64"
{
  echo 'FROM node:22-alpine'
  echo 'WORKDIR /app'
  first=1
  while IFS= read -r chunk; do
    if [ $first = 1 ]; then echo "RUN printf '%s' '$chunk' > /tmp/app.b64"; first=0
    else echo "RUN printf '%s' '$chunk' >> /tmp/app.b64"; fi
  done < "$tmp/app.b64"
  echo 'RUN base64 -d /tmp/app.b64 | tar xz -C /app && rm /tmp/app.b64 \'
  echo ' && V=$(date +%s) && find /app/public -type f \( -name "*.html" -o -name "*.js" -o -name "*.css" \) -exec sed -i "s/__V__/$V/g" {} +'
  echo 'ENV NODE_ENV=production DATA_DIR=/data'
  echo 'EXPOSE 3000'
  echo 'HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1'
  echo 'CMD ["sh", "-c", "PORT=3000 exec node server/server.mjs"]'
} > deploy/Dockerfile
echo "deploy/Dockerfile: $(wc -c < deploy/Dockerfile) bytes, $(grep -c '^RUN printf' deploy/Dockerfile) chunks"
