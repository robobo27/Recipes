#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

MODE="docker"
DO_BUILD=false

for arg in "$@"; do
  case "$arg" in
    --docker) MODE="docker" ;;
    --local) MODE="local" ;;
    --dev) MODE="dev" ;;
    --stop) MODE="stop" ;;
    --build) DO_BUILD=true ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/start.sh [mode] [--build]

Modes:
  --docker   Start via Docker Compose (default)
  --local    Start production Node.js server directly on this host
  --dev      Start Vite client + tsx server in hot-reload dev mode
  --stop     Stop the Docker Compose stack

Options:
  --build    Rebuild before starting (--docker or --local)
  -h, --help Show this help
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

load_dotenv() {
  if [ -f "$ROOT_DIR/.env" ]; then
    while IFS= read -r line || [ -n "$line" ]; do
      line="${line%$'\r'}"
      trimmed="${line#"${line%%[![:space:]]*}"}"
      [ -z "$trimmed" ] && continue
      case "$trimmed" in
        \#*) continue ;;
      esac
      case "$trimmed" in
        *=*) ;;
        *) continue ;;
      esac
      key="${trimmed%%=*}"
      key="${key%"${key##*[![:space:]]}"}"
      val="${trimmed#*=}"
      val="${val#"${val%%[![:space:]]*}"}"
      val="${val%"${val##*[![:space:]]}"}"
      case "$val" in
        \"*\") val="${val#\"}"; val="${val%\"}" ;;
        \'*\') val="${val#\'}"; val="${val%\'}" ;;
      esac
      if printf '%s' "$key" | grep -Eq '^[A-Za-z_][A-Za-z0-9_]*$'; then
        export "$key=$val"
      fi
    done < "$ROOT_DIR/.env"
  fi
}

case "$MODE" in
  docker)
    if [ "$DO_BUILD" = true ]; then
      docker compose up -d --build
    else
      docker compose up -d
    fi
    echo "Recipes running in Docker on http://localhost:${PORT:-3090}"
    ;;
  stop)
    docker compose down
    ;;
  local)
    load_dotenv
    export DATA_DIR="${DATA_DIR:-$ROOT_DIR/data}"
    export CLIENT_DIST_DIR="${CLIENT_DIST_DIR:-$ROOT_DIR/client/dist}"
    if [ "$DO_BUILD" = true ] || [ ! -f "$ROOT_DIR/server/dist/index.js" ] || [ ! -d "$CLIENT_DIST_DIR" ]; then
      "$ROOT_DIR/scripts/build.sh" --skip-tests
    fi
    echo "Starting Recipes server on http://localhost:${PORT:-3090} (DATA_DIR=$DATA_DIR)"
    exec node --no-warnings "$ROOT_DIR/server/dist/index.js"
    ;;
  dev)
    load_dotenv
    export DATA_DIR="${DATA_DIR:-$ROOT_DIR/data}"
    if [ ! -d "$ROOT_DIR/node_modules" ]; then
      npm install
    fi
    exec npm run dev
    ;;
esac
