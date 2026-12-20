#!/usr/bin/env bash
set -euo pipefail
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_DIR="${BACKUP_DIR:-/var/backups/yoursecretsanta}"
mkdir -p "$BACKUP_DIR"

pg_dump -Fc "$DATABASE_URL" > "${BACKUP_DIR}/yss_db_${TIMESTAMP}.dump"
find "$BACKUP_DIR" -name "yss_db_*.dump" -mtime +30 -delete
echo "Backup saved to ${BACKUP_DIR}/yss_db_${TIMESTAMP}.dump"
