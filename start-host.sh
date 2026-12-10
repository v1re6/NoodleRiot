#!/bin/sh
# Host Noodle Riot online from this computer (macOS / Linux).
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js is not installed. Get it from https://nodejs.org"; exit 1; }
[ -d node_modules/ws ] || npm install --no-fund --no-audit || exit 1
node server.js "$@"
