#!/usr/bin/env sh
# =============================================================================
# AURUM — restore: rebuild PostgreSQL (and optionally Redis) from a backup made
# by scripts/backup.sh. POSIX sh, fail-fast, with a DESTRUCTIVE-OP GUARD.
#
# This OVERWRITES the target database. It will not run unless you explicitly
# confirm — either interactively (type the database name) or non-interactively
# with FORCE_RESTORE=yes.
#
# USAGE
#   scripts/restore.sh ./backups/20260602T031500Z              # interactive confirm
#   FORCE_RESTORE=yes scripts/restore.sh ./backups/<ts>        # CI / scripted
#   RESTORE_REDIS=yes scripts/restore.sh ./backups/<ts>        # also restore Redis
#
# Safety:
#   * Refuses to run when AURUM_ENV=prod unless ALLOW_PROD_RESTORE=yes is ALSO set.
#   * Requires confirmation that exactly matches the target database name.
#   * Verifies SHA256SUMS before touching anything.
#   * Restores Postgres into a clean schema (--clean --if-exists) from the custom
#     dump; the plain SQL.gz is a fallback.
# =============================================================================
set -eu
# shellcheck disable=SC3040
(set -o pipefail 2>/dev/null) && set -o pipefail || true

log()  { printf '%s [restore] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die()  { printf '%s [restore][ERROR] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; exit 1; }
warn() { printf '%s [restore][WARN] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }

SRC="${1:-${RESTORE_SRC:-}}"
[ -n "$SRC" ] || die "usage: $0 <backup-dir>   (a timestamped dir created by backup.sh)"
[ -d "$SRC" ] || die "backup dir not found: $SRC"

# ----------------------------------------------------------------------------
# Connection params — same derivation as backup.sh.
# ----------------------------------------------------------------------------
PGHOST="${PGHOST:-}"; PGPORT="${PGPORT:-}"; PGUSER="${PGUSER:-}"; PGDATABASE="${PGDATABASE:-}"
REDIS_HOST="${REDIS_HOST:-}"; REDIS_PORT="${REDIS_PORT:-}"; REDIS_PASSWORD="${REDIS_PASSWORD:-}"

parse_database_url() {
  url="${AURUM_DATABASE_URL:-}"; [ -n "$url" ] || return 0
  rest="${url#*://}"; creds="${rest%@*}"
  case "$rest" in *@*) hostpart="${rest#*@}" ;; *) hostpart="$rest"; creds="" ;; esac
  hostport="${hostpart%%/*}"; db="${hostpart#*/}"; db="${db%%\?*}"
  u=""; p=""
  if [ -n "$creds" ]; then u="${creds%%:*}"; case "$creds" in *:*) p="${creds#*:}" ;; esac; fi
  h="${hostport%%:*}"; case "$hostport" in *:*) prt="${hostport#*:}" ;; *) prt="" ;; esac
  [ -n "$PGUSER" ]     || PGUSER="$u"
  [ -n "$PGHOST" ]     || PGHOST="$h"
  [ -n "$PGPORT" ]     || PGPORT="$prt"
  [ -n "$PGDATABASE" ] || PGDATABASE="$db"
  if [ -z "${PGPASSWORD:-}" ] && [ -n "$p" ]; then PGPASSWORD="$p"; export PGPASSWORD; fi
}
parse_redis_url() {
  url="${AURUM_REDIS_URL:-}"; [ -n "$url" ] || return 0
  rest="${url#*://}"
  case "$rest" in
    *@*) cred="${rest%@*}"; hostpart="${rest#*@}"
         case "$cred" in *:*) rp="${cred#*:}" ;; *) rp="" ;; esac
         [ -n "$REDIS_PASSWORD" ] || REDIS_PASSWORD="$rp" ;;
    *)   hostpart="$rest" ;;
  esac
  hp="${hostpart%%/*}"
  [ -n "$REDIS_HOST" ] || REDIS_HOST="${hp%%:*}"
  case "$hp" in *:*) [ -n "$REDIS_PORT" ] || REDIS_PORT="${hp#*:}" ;; esac
}
parse_database_url; parse_redis_url
PGHOST="${PGHOST:-localhost}"; PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-aurum}"; PGDATABASE="${PGDATABASE:-aurum}"
REDIS_HOST="${REDIS_HOST:-localhost}"; REDIS_PORT="${REDIS_PORT:-6379}"
export PGHOST PGPORT PGUSER PGDATABASE

# ----------------------------------------------------------------------------
# Preflight tools + artifacts.
# ----------------------------------------------------------------------------
command -v pg_restore >/dev/null 2>&1 || die "pg_restore not found in PATH"
command -v psql       >/dev/null 2>&1 || die "psql not found in PATH"

PG_DUMP="$SRC/postgres.dump"
PG_SQL_GZ="$SRC/postgres.sql.gz"
REDIS_GZ="$SRC/redis.rdb.gz"
[ -f "$PG_DUMP" ] || [ -f "$PG_SQL_GZ" ] || die "no Postgres artifact in $SRC (need postgres.dump or postgres.sql.gz)"

# Verify checksums if present (refuse a corrupt/tampered backup).
if [ -f "$SRC/SHA256SUMS" ] && command -v sha256sum >/dev/null 2>&1; then
  log "verifying SHA256SUMS"
  ( cd "$SRC" && sha256sum -c SHA256SUMS ) >/dev/null 2>&1 \
    || die "checksum verification FAILED for $SRC — refusing to restore"
  log "checksums OK"
else
  warn "skipping checksum verification (no SHA256SUMS or no sha256sum)"
fi

# ----------------------------------------------------------------------------
# DESTRUCTIVE-OP GUARD.
# ----------------------------------------------------------------------------
if [ "${AURUM_ENV:-local}" = "prod" ] && [ "${ALLOW_PROD_RESTORE:-no}" != "yes" ]; then
  die "AURUM_ENV=prod: refusing to restore. Set ALLOW_PROD_RESTORE=yes to override (you almost never want this on a live DB)."
fi

cat >&2 <<EOF

  ============================================================================
   DESTRUCTIVE RESTORE
   This will DROP and recreate objects in the target database, REPLACING all
   current data with the backup contents.

     source backup : $SRC
     target db     : $PGUSER@$PGHOST:$PGPORT/$PGDATABASE
     restore redis : ${RESTORE_REDIS:-no}
     environment   : ${AURUM_ENV:-local}

   Recommended: stop the api/worker/bot first so nothing writes during restore.
  ============================================================================

EOF

if [ "${FORCE_RESTORE:-no}" = "yes" ]; then
  log "FORCE_RESTORE=yes — skipping interactive confirmation"
else
  if [ ! -t 0 ]; then
    die "no TTY for confirmation and FORCE_RESTORE!=yes — aborting. Set FORCE_RESTORE=yes for non-interactive runs."
  fi
  printf 'Type the target database name (%s) to proceed: ' "$PGDATABASE" >&2
  read -r CONFIRM
  [ "$CONFIRM" = "$PGDATABASE" ] || die "confirmation mismatch ('$CONFIRM' != '$PGDATABASE') — aborting"
fi

# ----------------------------------------------------------------------------
# Restore PostgreSQL.
# Prefer the custom dump (parallel, --clean --if-exists). Fall back to SQL.gz.
# ----------------------------------------------------------------------------
if [ -f "$PG_DUMP" ]; then
  log "pg_restore (custom) into $PGDATABASE"
  # --clean --if-exists drops existing objects first; --no-owner/--no-privileges
  # keep it portable; --single-transaction makes the whole restore atomic so a
  # failure leaves the DB unchanged rather than half-restored.
  pg_restore --clean --if-exists --no-owner --no-privileges \
    --single-transaction --exit-on-error \
    --dbname="$PGDATABASE" "$PG_DUMP" \
    || die "pg_restore failed"
else
  log "restoring from plain SQL.gz into $PGDATABASE"
  gzip -dc "$PG_SQL_GZ" \
    | psql --set ON_ERROR_STOP=on --single-transaction --dbname="$PGDATABASE" \
    || die "psql restore failed"
fi
log "Postgres restore complete"

# ----------------------------------------------------------------------------
# Optionally restore Redis. Off by default — Redis state is non-authoritative
# (sessions, rate-limit buckets, idempotency cache). Restoring stale sessions can
# be undesirable, so it's opt-in via RESTORE_REDIS=yes.
# This loads keys via RESTORE-over-the-wire is not portable; instead we document
# the file-swap path and only attempt a live flush+load when explicitly asked.
# ----------------------------------------------------------------------------
if [ "${RESTORE_REDIS:-no}" = "yes" ]; then
  if [ ! -f "$REDIS_GZ" ]; then
    warn "RESTORE_REDIS=yes but no redis.rdb.gz in $SRC — skipping Redis."
  elif ! command -v redis-cli >/dev/null 2>&1; then
    warn "redis-cli not found — cannot restore Redis. Skipping."
  else
    REDIS_AUTH=""
    [ -n "$REDIS_PASSWORD" ] && REDIS_AUTH="-a $REDIS_PASSWORD --no-auth-warning"
    cat >&2 <<EOF

  Redis restore via redis-cli requires loading the RDB into the server's data
  dir and restarting it (RDB cannot be streamed back in over the wire). Do:

    1. Stop the Redis service.
    2. gzip -dc "$REDIS_GZ" > <redis-data-dir>/dump.rdb
    3. Start Redis (it loads dump.rdb on boot).

  This script will FLUSH the current Redis to avoid mixing old/new keys, but the
  actual RDB load is a file-level operation you must complete out-of-band.
EOF
    if [ "${FORCE_RESTORE:-no}" = "yes" ] || { [ -t 0 ] && printf 'Flush current Redis now? type FLUSH: ' >&2 && read -r RC && [ "$RC" = "FLUSH" ]; }; then
      # shellcheck disable=SC2086
      redis-cli -h "$REDIS_HOST" -p "$REDIS_PORT" $REDIS_AUTH FLUSHALL >/dev/null \
        && log "Redis FLUSHALL done — now place dump.rdb and restart Redis (see above)" \
        || warn "Redis FLUSHALL failed"
    else
      warn "Redis flush skipped."
    fi
  fi
fi

log "DONE."
cat >&2 <<EOF

  Post-restore checklist:
    1. Run migrations to head (in case the backup predates a schema change):
         alembic upgrade head
    2. Start api/worker/bot.
    3. Verify the money invariant before reopening withdrawals:
         curl -s -H 'X-Admin-Token: <token>' http://<api>/api/admin/pnl
       and confirm the reconciliation worker logs 'reconciliation_ok'
       (aurum_ledger_conserved == 1). Keep withdrawals halted until it is.
EOF
