#!/bin/sh
set -eu

DATA_DIR="${DATA_DIR:-/data}"
mkdir -p "$DATA_DIR/uploads"
chown -R node:node "$DATA_DIR"
chmod 600 "$DATA_DIR"/recipes.db "$DATA_DIR"/recipes.db-wal "$DATA_DIR"/recipes.db-shm 2>/dev/null || true

exec su-exec node "$@"
