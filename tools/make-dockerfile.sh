#!/bin/bash
# Builds deploy/Dockerfile with the app code embedded, because this project has no git
# remote: Coolify builds straight from this Dockerfile.
#
# Coolify ships the whole Dockerfile to its build helper as ONE shell argument, which
# Linux caps at 128 KiB (MAX_ARG_STRLEN), and it base64-encodes it first. So the
# Dockerfile must stay under ~95 KB. To fit, public JS/CSS are minified with esbuild
# (esbuild keeps top-level names of plain scripts, which the <script> files share;
# the e2e suites are run against deploy/app before shipping)
# and the tarball is brotli-compressed; the image unpacks it with Node's zlib.
#
# Also leaves the exact deployed tree in deploy/app/ so it can be tested before shipping.
set -euo pipefail
cd "$(dirname "$0")/.."
ESBUILD="${ESBUILD:-/tmp/claude-1001/esb/node_modules/.bin/esbuild}"
[ -x "$ESBUILD" ] || { echo "esbuild not found at $ESBUILD (npm i esbuild@0.24.2 there, or set ESBUILD)"; exit 1; }
ref="${1:-HEAD}"
rm -rf deploy/app && mkdir -p deploy/app
# Only committed code is deployed (never half-written work in the tree).
git archive --format=tar "$ref" public server | tar x -C deploy/app
rm -rf deploy/app/server/test
find deploy/app/public -name '*.js' -print0 | while IFS= read -r -d '' f; do
  "$ESBUILD" "$f" --minify --log-level=warning --outfile="$f" --allow-overwrite
done
find deploy/app/server -name '*.mjs' -print0 | while IFS= read -r -d '' f; do
  "$ESBUILD" "$f" --minify --format=esm --log-level=warning --outfile="$f" --allow-overwrite
done
find deploy/app/public -name '*.css' -print0 | while IFS= read -r -d '' f; do
  "$ESBUILD" "$f" --minify --log-level=warning --outfile="$f" --allow-overwrite
done
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tar cf "$tmp/app.tar" -C deploy/app public server
node -e "const z=require('zlib'),fs=require('fs');fs.writeFileSync(process.argv[2],z.brotliCompressSync(fs.readFileSync(process.argv[1]),{params:{[z.constants.BROTLI_PARAM_QUALITY]:11,[z.constants.BROTLI_PARAM_LGWIN]:24}}))" "$tmp/app.tar" "$tmp/app.br"
# Z85 (ZeroMQ base85): 25% overhead instead of base64's 33%, and no quotes/backslashes.
node -e '
const fs=require("fs");const A="0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#";
let b=fs.readFileSync(process.argv[1]);const pad=(4-b.length%4)%4;b=Buffer.concat([b,Buffer.alloc(pad)]);
let o="";for(let i=0;i<b.length;i+=4){let v=b.readUInt32BE(i);let c="";for(let k=0;k<5;k++){c=A[v%85]+c;v=Math.floor(v/85);}o+=c;}
o=pad+o;const L=60000;let out="";for(let i=0;i<o.length;i+=L)out+=o.slice(i,i+L)+"\n";fs.writeFileSync(process.argv[2],out);
' "$tmp/app.br" "$tmp/app.z85"
{
  echo 'FROM node:22-alpine'
  echo 'WORKDIR /app'
  first=1
  while IFS= read -r chunk; do
    if [ $first = 1 ]; then echo "RUN printf '%s' '$chunk' > /tmp/app.z85"; first=0
    else echo "RUN printf '%s' '$chunk' >> /tmp/app.z85"; fi
  done < "$tmp/app.z85"
  echo "RUN node -e \"const z=require('zlib'),fs=require('fs');const A='0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%\\\$#';const s=fs.readFileSync('/tmp/app.z85','utf8');const pad=+s[0];const d=s.slice(1);const m={};for(let i=0;i<85;i++)m[A[i]]=i;const b=Buffer.alloc(d.length/5*4);for(let i=0,j=0;i<d.length;i+=5,j+=4){let v=0;for(let k=0;k<5;k++)v=v*85+m[d[i+k]];b.writeUInt32BE(v>>>0,j);}fs.writeFileSync('/tmp/app.tar',z.brotliDecompressSync(b.subarray(0,b.length-pad)))\" \\"
  echo ' && tar xf /tmp/app.tar -C /app && rm /tmp/app.z85 /tmp/app.tar \'
  echo ' && V=$(date +%s) && find /app/public -type f \( -name "*.html" -o -name "*.js" -o -name "*.css" \) -exec sed -i "s/__V__/$V/g" {} +'
  echo 'ENV NODE_ENV=production DATA_DIR=/data'
  echo 'EXPOSE 3000'
  echo 'HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1'
  echo 'CMD ["sh", "-c", "PORT=3000 exec node server/server.mjs"]'
} > deploy/Dockerfile
size=$(wc -c < deploy/Dockerfile)
echo "deploy/Dockerfile: $size bytes"
if [ "$size" -gt 97000 ]; then echo "TOO BIG for Coolify (hard limit ~98000, proven ok: 96174)"; exit 1; fi
