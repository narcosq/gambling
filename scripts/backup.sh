#!/usr/bin/env sh
# =============================================================================
# AURUM — backup: PostgreSQL logical dump + Redis RDB snapshot, timestamped,
# with retention pruning. POSIX sh, fail-fast.
#
# Produces, under $BACKUP_DIR/<UTC-timestamp>/:
#   postgres.dump        pg_dump custom format (-Fc), restorable with pg_restore
#   postgres.sql.gz      gzipped plain SQL (human-diffable / portable fallback)
#   redis.rdb.gz         gzipped Redis RDB point-in-time snapshot (BGSAVE)
#   MANIFEST.txt         what/when/where + sha256 checksums of each artifact
#   SHA256SUMS           checksums alone, for `sha256sum -c`
#
# The ledger is the source of truth for money; Redis holds sessions, rate-limit
# buckets, idempotency cache and the crash pub/sub — losing it is recoverable but
# we snapshot it for a clean, fast RTO.
#
# USAGE
#   scripts/backup.sh                         # uses env / .env defaults
#   BACKUP_DIR=/srv/backups scripts/backup.sh
#   RETENTION_DAYS=14 scripts/backup.sh
#
# Designed to run from cron, a CI job, or the k8s CronJob
# (deploy/k8s/backup-cronjob.yaml). Connection params are read from the same
# AURUM_* environment the app uses, or PG*/REDIS_* overrides.
# =============================================================================
set -eu
# pipefail isn't in strict POSIX sh, but every shell we target (bash, dash, ash,
# busybox, ksh) supports it. Enable it where available so a failed `pg_dump |
# gzip` is caught, not masked by gzip's success.
# shellcheck disable=SC3040
(set -o pipefail 2>/dev/null) && set -o pipefail || true

# ----------------------------------------------------------------------------
# Config (env-overridable). Defaults mirror docker-compose / .env.example.
# ----------------------------------------------------------------------------
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

# Postgres. Prefer explicit PG* vars; otherwise parse AURUM_DATABASE_URL; else
# fall back to compose defaults. AURUM_DATABASE_URL looks like:
#   postgresql+asyncpg://aurum:aurum@postgres:5432/aurum
PGHOST="${PGHOST:-}"
PGPORT="${PGPORT:-}"
PGUSER="${PGUSER:-}"
PGDATABASE="${PGDATABASE:-}"
# PGPASSWORD is honored by pg_dump directly if exported.

# Redis.
REDIS_HOST="${REDIS_HOST:-}"
REDIS_PORT="${REDIS_PORT:-}"
REDIS_PASSWORD="${REDIS_PASSWORD:-}"

log() { printf '%s [backup] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() { printf '%s [backup][ERROR] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; exit 1; }

# ----------------------------------------------------------------------------
# Derive Postgres connection from AURUM_DATABASE_URL when PG* are not set.
# Strips any "+driver" (asyncpg/psycopg) from the scheme.
# ----------------------------------------------------------------------------
parse_database_url() {
  url="${AURUM_DATABASE_URL:-}"
  [ -n "$url" ] || return 0
  # postgresql+asyncpg://user:pass@host:port/db  ->  user pass host port db
  rest="${url#*://}"                 # user:pass@host:port/db
  creds="${rest%@*}"                 # user:pass   (only if an @ is present)
  case "$rest" in
    *@*) hostpart="${rest#*@}" ;;    # host:port/db
    *)   hostpart="$rest"; creds="" ;;
  esac
  hostport="${hostpart%%/*}"         # host:port
  db="${hostpart#*/}"; db="${db%%\?*}"  # db (strip ?query)
  u=""; p=""
  if [ -n "$creds" ]; then
    u="${creds%%:*}"
    case "$creds" in *:*) p="${creds#*:}" ;; esac
  fi
  h="${hostport%%:*}"
  case "$hostport" in *:*) prt="${hostport#*:}" ;; *) prt="" ;; esac

  [ -n "$PGUSER" ]     || PGUSER="$u"
  [ -n "$PGHOST" ]     || PGHOST="$h"
  [ -n "$PGPORT" ]     || PGPORT="$prt"
  [ -n "$PGDATABASE" ] || PGDATABASE="$db"
  if [ -z "${PGPASSWORD:-}" ] && [ -n "$p" ]; then
    PGPASSWORD="$p"
    export PGPASSWORD
  fi
}

parse_redis_url() {
  url="${AURUM_REDIS_URL:-}"
  [ -n "$url" ] || return 0
  # redis://[:password@]host:port/db
  rest="${url#*://}"
  case "$rest" in
    *@*)
      cred="${rest%@*}"
      hostpart="${rest#*@}"
      # cred may be "" or ":password" or "user:password"
      case "$cred" in *:*) rp="${cred#*:}" ;; *) rp="" ;; esac
      [ -n "$REDIS_PASSWORD" ] || REDIS_PASSWORD="$rp"
      ;;
    *) hostpart="$rest" ;;
  esac
  hp="${hostpart%%/*}"
  [ -n "$REDIS_HOST" ] || REDIS_HOST="${hp%%:*}"
  case "$hp" in *:*) [ -n "$REDIS_PORT" ] || REDIS_PORT="${hp#*:}" ;; esac
}

parse_database_url
parse_redis_url

# Final defaults (compose service names / standard ports).
PGHOST="${PGHOST:-localhost}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-aurum}"
PGDATABASE="${PGDATABASE:-aurum}"
REDIS_HOST="${REDIS_HOST:-localhost}"
REDIS_PORT="${REDIS_PORT:-6379}"
export PGHOST PGPORT PGUSER PGDATABASE

# ----------------------------------------------------------------------------
# Preflight: required tools.
# ----------------------------------------------------------------------------
command -v pg_dump >/dev/null 2>&1 || die "pg_dump not found in PATH"
command -v gzip    >/dev/null 2>&1 || die "gzip not found in PATH"
HAVE_REDIS_CLI=1
command -v redis-cli >/dev/null 2>&1 || HAVE_REDIS_CLI=0

# sha256 helper that works across coreutils / busybox / macOS.
sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}';
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}';
  else echo "n/a"; fi
}

# ----------------------------------------------------------------------------
# Target directory.
# ----------------------------------------------------------------------------
TS="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$BACKUP_DIR/$TS"
mkdir -p "$DEST"
log "writing backup to $DEST (pg=$PGUSER@$PGHOST:$PGPORT/$PGDATABASE redis=$REDIS_HOST:$REDIS_PORT)"

PG_DUMP="$DEST/postgres.dump"
PG_SQL_GZ="$DEST/postgres.sql.gz"
REDIS_GZ="$DEST/redis.rdb.gz"

# ----------------------------------------------------------------------------
# 1) PostgreSQL — custom-format dump (parallel-restorable) + plain SQL.gz.
# --no-owner/--no-privileges keep the dump portable across role names.
# ----------------------------------------------------------------------------
log "pg_dump (custom format) -> $PG_DUMP"
pg_dump --format=custom --compress=9 --no-owner --no-privileges \
  --file="$PG_DUMP" "$PGDATABASE" \
  || die "pg_dump (custom) failed"

log "pg_dump (plain sql, gzipped) -> $PG_SQL_GZ"
pg_dump --format=plain --no-owner --no-privileges "$PGDATABASE" \
  | gzip -9 > "$PG_SQL_GZ" \
  || die "pg_dump (plain) failed"

# ----------------------------------------------------------------------------
# 2) Redis — point-in-time RDB snapshot via BGSAVE, then copy the dump.rdb.
# When we can't reach the data file directly (managed Redis), fall back to
# `redis-cli --rdb` which streams a fresh RDB over the wire.
# ----------------------------------------------------------------------------
if [ "$HAVE_REDIS_CLI" -eq 1 ]; then
  REDIS_AUTH=""
  [ -n "$REDIS_PASSWORD" ] && REDIS_AUTH="-a $REDIS_PASSWORD --no-auth-warning"
  # `--rdb -` streams an RDB to stdout; portable and works against managed Redis.
  log "redis-cli --rdb (stream) -> $REDIS_GZ"
  # shellcheck disable=SC2086
  if redis-cli -h "$REDIS_HOST" -p "$REDIS_PORT" $REDIS_AUTH --rdb - 2>/dev/null \
       | gzip -9 > "$REDIS_GZ" && [ -s "$REDIS_GZ" ]; then
    log "redis snapshot captured"
  else
    # Fallback: trigger BGSAVE and warn that we couldn't pull the file.
    # shellcheck disable=SC2086
    redis-cli -h "$REDIS_HOST" -p "$REDIS_PORT" $REDIS_AUTH BGSAVE >/dev/null 2>&1 || true
    rm -f "$REDIS_GZ"
    log "WARN: could not stream Redis RDB (BGSAVE triggered server-side; snapshot not collected here). Continuing — Redis state is non-authoritative."
  fi
else
  log "WARN: redis-cli not found; skipping Redis snapshot (non-authoritative state)."
fi

# ----------------------------------------------------------------------------
# 3) Manifest + checksums.
# ----------------------------------------------------------------------------
{
  echo "AURUM backup manifest"
  echo "created_utc: $TS"
  echo "host: $(hostname 2>/dev/null || echo unknown)"
  echo "postgres: $PGUSER@$PGHOST:$PGPORT/$PGDATABASE"
  echo "redis: $REDIS_HOST:$REDIS_PORT"
  echo "artifacts:"
  for f in "$PG_DUMP" "$PG_SQL_GZ" "$REDIS_GZ"; do
    [ -f "$f" ] || continue
    sz="$(wc -c < "$f" 2>/dev/null | tr -d ' ')"
    printf '  - %s  (%s bytes)  sha256=%s\n' "$(basename "$f")" "$sz" "$(sha256_of "$f")"
  done
} > "$DEST/MANIFEST.txt"

# Machine-checkable sums (run `sha256sum -c SHA256SUMS` inside the dir to verify).
: > "$DEST/SHA256SUMS"
for f in "$PG_DUMP" "$PG_SQL_GZ" "$REDIS_GZ"; do
  [ -f "$f" ] || continue
  printf '%s  %s\n' "$(sha256_of "$f")" "$(basename "$f")" >> "$DEST/SHA256SUMS"
done

log "manifest written: $DEST/MANIFEST.txt"

# ----------------------------------------------------------------------------
# 4) Optional offsite copy to an object store (placeholder, opt-in).
# Set BACKUP_S3_URI=s3://bucket/prefix and have the aws CLI configured.
# ----------------------------------------------------------------------------
if [ -n "${BACKUP_S3_URI:-}" ]; then
  if command -v aws >/dev/null 2>&1; then
    log "uploading to ${BACKUP_S3_URI%/}/$TS/"
    aws s3 cp --recursive "$DEST" "${BACKUP_S3_URI%/}/$TS/" \
      || log "WARN: object-store upload failed (local copy retained)"
  else
    log "WARN: BACKUP_S3_URI set but aws CLI not found; skipping offsite copy."
  fi
fi

# ----------------------------------------------------------------------------
# 5) Retention — prune backup directories older than RETENTION_DAYS.
# Guarded: only ever deletes timestamped dirs UNDER $BACKUP_DIR, never the root.
# ----------------------------------------------------------------------------
if [ "$RETENTION_DAYS" -gt 0 ] 2>/dev/null && [ -d "$BACKUP_DIR" ]; then
  log "pruning backups older than ${RETENTION_DAYS}d under $BACKUP_DIR"
  # -mindepth/-maxdepth keep this scoped to immediate children. The name pattern
  # ensures we only touch our own timestamped dirs.
  find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d \
       -name '20*T*Z' -mtime "+$RETENTION_DAYS" -prune \
       -exec rm -rf {} + 2>/dev/null || true
fi

log "DONE. Backup at $DEST"
echo "$DEST"
