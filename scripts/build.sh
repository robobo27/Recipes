#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

DO_INSTALL=false
SKIP_TESTS=false
BUILD_DOCKER=false

for arg in "$@"; do
  case "$arg" in
    --install) DO_INSTALL=true ;;
    --skip-tests) SKIP_TESTS=true ;;
    --docker) BUILD_DOCKER=true ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/build.sh [options]

Options:
  --install     Run npm install before building
  --skip-tests  Skip unit tests before building
  --docker      Also build the Docker image via docker compose build
  -h, --help    Show this help
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

if [ "$DO_INSTALL" = true ] || [ ! -d "$ROOT_DIR/node_modules" ]; then
  echo "Installing dependencies..."
  npm install
fi

if [ "$SKIP_TESTS" = false ]; then
  echo "Running unit tests..."
  npm test
fi

echo "Running typecheck..."
npm run typecheck

echo "Building workspaces (shared, server, client)..."
npm run build

if [ "$BUILD_DOCKER" = true ]; then
  echo "Building Docker image..."
  docker compose build
fi

echo "Build complete."
