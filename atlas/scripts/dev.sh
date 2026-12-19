#!/usr/bin/env bash
set -euo pipefail

# One-command launcher for ATLAS Visual Intelligence (Linux / macOS)
# Usage:
#   ./scripts/dev.sh
#   ./scripts/dev.sh --no-tunnel
#   ./scripts/dev.sh --ngrok

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ATLAS_ROOT="$(dirname "$SCRIPT_DIR")"
BACKEND_DIR="$ATLAS_ROOT/backend"
FRONTEND_DIR="$ATLAS_ROOT/frontend"
VENV_PYTHON="$BACKEND_DIR/.venv/bin/python"
ENV_FILE="$ATLAS_ROOT/.env"

NO_TUNNEL=0
PROVIDER="cloudflared"

for arg in "$@"; do
  case "$arg" in
    --no-tunnel) NO_TUNNEL=1 ;;
    --ngrok) PROVIDER="ngrok" ;;
    --cloudflared) PROVIDER="cloudflared" ;;
    *) echo "Unknown option: $arg"; exit 1 ;;
  esac
done

if [[ ! -x "$VENV_PYTHON" ]]; then
  echo "Error: Backend venv not found at $VENV_PYTHON. See README.md for setup." >&2
  exit 1
fi

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

ATLAS_PORT="${ATLAS_PORT:-8000}"
FRONTEND_PORT="5173"
TOKEN="${ATLAS_TOKEN:-}"
export VITE_BACKEND_HTTP="http://127.0.0.1:${ATLAS_PORT}"
export VITE_BACKEND_WS="ws://127.0.0.1:${ATLAS_PORT}"

PIDS=()
TUNNEL_LOG="$(mktemp)"

cleanup() {
  echo ""
  echo "Shutting down ATLAS services..."
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  rm -f "$TUNNEL_LOG"
}
trap cleanup EXIT INT TERM

print_qr() {
  local url="$1"
  "$VENV_PYTHON" -c "import qrcode; qr = qrcode.QRCode(border=1); qr.add_data('$url'); qr.make(fit=True); qr.print_ascii(invert=True)" 2>/dev/null || true
}

echo "=================================================="
echo " ATLAS Visual Intelligence — Dev Launcher"
echo "=================================================="

echo "[1/3] Starting FastAPI backend on port $ATLAS_PORT..."
(cd "$BACKEND_DIR" && "$VENV_PYTHON" -m uvicorn app.main:app --host 0.0.0.0 --port "$ATLAS_PORT") &
PIDS+=($!)

echo "[2/3] Starting Vite frontend on port $FRONTEND_PORT..."
(cd "$FRONTEND_DIR" && npm run dev) &
PIDS+=($!)

for _ in $(seq 1 45); do
  if curl -fsS "http://127.0.0.1:${ATLAS_PORT}/health" >/dev/null 2>&1; then
    echo "      Backend ready on http://127.0.0.1:${ATLAS_PORT}"
    break
  fi
  sleep 1
done

echo ""
echo "Desktop Local URL : http://localhost:${FRONTEND_PORT}"

if [[ "$NO_TUNNEL" -eq 1 ]]; then
  echo "Tunnel disabled (--no-tunnel). Press Ctrl+C to stop."
  wait
  exit 0
fi

if [[ "$PROVIDER" == "cloudflared" ]]; then
  if ! command -v cloudflared >/dev/null 2>&1; then
    echo "Warning: cloudflared not found. Install cloudflared or pass --ngrok." >&2
    wait
    exit 0
  fi
  echo "[3/3] Starting Cloudflare Quick Tunnel (HTTPS -> localhost:${FRONTEND_PORT})..."
  cloudflared tunnel --url "http://localhost:${FRONTEND_PORT}" --no-autoupdate >"$TUNNEL_LOG" 2>&1 &
  PIDS+=($!)

  PUBLIC_URL=""
  for _ in $(seq 1 30); do
    PUBLIC_URL="$(grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -n1 || true)"
    if [[ -n "$PUBLIC_URL" ]]; then
      break
    fi
    sleep 0.5
  done

  if [[ -n "$PUBLIC_URL" ]]; then
    PHONE_URL="$PUBLIC_URL"
    [[ -n "$TOKEN" ]] && PHONE_URL="${PUBLIC_URL}/?token=${TOKEN}"
    echo ""
    echo "=================================================="
    echo " OPEN THIS HTTPS URL ON YOUR PHONE:"
    echo " $PHONE_URL"
    echo "=================================================="
    print_qr "$PHONE_URL"
  else
    echo "Warning: Could not parse trycloudflare.com URL:" >&2
    cat "$TUNNEL_LOG"
  fi
else
  if ! command -v ngrok >/dev/null 2>&1; then
    echo "Warning: ngrok not found." >&2
    exit 1
  fi
  echo "[3/3] Starting ngrok tunnel (HTTPS -> localhost:${FRONTEND_PORT})..."
  ngrok http "$FRONTEND_PORT" >/dev/null 2>&1 &
  PIDS+=($!)
  sleep 2
  PUBLIC_URL="$(curl -fsS http://127.0.0.1:4040/api/tunnels | "$VENV_PYTHON" -c "import sys,json; t=json.load(sys.stdin)['tunnels']; print(next((x['public_url'] for x in t if x['proto']=='https'), ''))" || true)"
  if [[ -n "$PUBLIC_URL" ]]; then
    PHONE_URL="$PUBLIC_URL"
    [[ -n "$TOKEN" ]] && PHONE_URL="${PUBLIC_URL}/?token=${TOKEN}"
    echo "OPEN THIS HTTPS URL ON YOUR PHONE: $PHONE_URL"
    print_qr "$PHONE_URL"
  fi
fi

echo "Press Ctrl+C to stop all ATLAS services..."
wait
