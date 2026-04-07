#!/usr/bin/env bash
set -euo pipefail

if [[ ! -x .venv/bin/uvicorn ]]; then
  echo "Missing Python environment. Run: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt"
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js/npm is required to run the web UI."
  exit 1
fi
if [[ ! -d node_modules ]]; then
  echo "Installing frontend dependencies..."
  npm install
fi

api_pid=""
if ! curl --silent --fail http://127.0.0.1:8000/api/health >/dev/null; then
  ./.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 &
  api_pid=$!
fi
cleanup() {
  if [[ -n "$api_pid" ]]; then
    kill "$api_pid" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

npm run dev -- --host 127.0.0.1
