#!/bin/bash
# Redeploys the COMMITTED code to https://olimpiadas.becode.com.ar (Coolify of becode).
# Needs ~/.credentials/coolify-becode.env (COOLIFY_API_URL, COOLIFY_API_TOKEN); never printed.
set -euo pipefail
cd "$(dirname "$0")/.."
APP=qgfwouphbkieqh3tarkvjtyo
./tools/make-dockerfile.sh "${1:-HEAD}"
set -a; . ~/.credentials/coolify-becode.env; set +a
python3 - "$APP" <<'EOF'
import base64, json, os, sys, time, urllib.request
app = sys.argv[1]
H = {'Authorization': 'Bearer ' + os.environ['COOLIFY_API_TOKEN'], 'Content-Type': 'application/json',
     'Accept': 'application/json', 'User-Agent': 'curl/8'}
def call(method, path, body=None):
    req = urllib.request.Request(os.environ['COOLIFY_API_URL'] + path, method=method, headers=H,
                                 data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read().decode() or '{}')
df = base64.b64encode(open('deploy/Dockerfile', 'rb').read()).decode()
call('PATCH', f'/applications/{app}', {'dockerfile': df})
dep = call('POST', f'/deploy?uuid={app}&force=true')['deployments'][0]['deployment_uuid']
for _ in range(80):
    st = call('GET', f'/deployments/{dep}').get('status')
    if st in ('finished', 'failed', 'cancelled'):
        break
    time.sleep(6)
print('deployment', dep, st)
sys.exit(0 if st == 'finished' else 1)
EOF
for i in $(seq 1 20); do
  code=$(curl -s -o /dev/null -w '%{http_code}' https://olimpiadas.becode.com.ar/healthz || true)
  [ "$code" = 200 ] && { echo "live: healthz 200"; exit 0; }
  sleep 5
done
echo "healthz not 200 (last: $code)"; exit 1
