#!/bin/bash
# Pushes the current branch and redeploys https://olimpiadas.becode.com.ar from git
# (Coolify of becode, app built from becodeb/olimpiadas-robots with its Dockerfile).
# Needs ~/.credentials/coolify-becode.env (COOLIFY_API_URL, COOLIFY_API_TOKEN); never printed.
set -euo pipefail
cd "$(dirname "$0")/.."
APP=jxt7n1dtcq0odvgqot5daces
git push -q origin HEAD
set -a; . ~/.credentials/coolify-becode.env; set +a
python3 - "$APP" <<'PY'
import json, os, sys, time, urllib.request
app = sys.argv[1]
H = {'Authorization': 'Bearer ' + os.environ['COOLIFY_API_TOKEN'], 'Accept': 'application/json', 'User-Agent': 'curl/8'}
def call(method, path):
    req = urllib.request.Request(os.environ['COOLIFY_API_URL'] + path, method=method, headers=H)
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read().decode() or '{}')
dep = call('POST', f'/deploy?uuid={app}&force=true')['deployments'][0]['deployment_uuid']
for _ in range(100):
    st = call('GET', f'/deployments/{dep}').get('status')
    if st in ('finished', 'failed', 'cancelled'):
        break
    time.sleep(6)
print('deployment', dep, st)
sys.exit(0 if st == 'finished' else 1)
PY
for i in $(seq 1 20); do
  code=$(curl -s -o /dev/null -w '%{http_code}' https://olimpiadas.becode.com.ar/healthz || true)
  [ "$code" = 200 ] && { echo "live: healthz 200"; exit 0; }
  sleep 5
done
echo "healthz not 200 (last: $code)"; exit 1
