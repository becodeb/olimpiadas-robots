#!/bin/bash
set -e
cd "$(dirname "$0")"
{ cat shell.html; echo '<script>'; cat ../public/core.js draw.js app-a.js app-b.js; echo '</script>'; } > olimpiadas.html
wc -c olimpiadas.html
