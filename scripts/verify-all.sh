#!/usr/bin/env bash
# One-command verification for the Owner / Account 1 on a NETWORKED machine with Docker + Supabase CLI.
# Runs every gate in order, records the real exit code and tail of output for each, and writes
# docs/reports/verification-run.md. It never touches a hosted Supabase project (local stack only).
set -u
cd "$(dirname "$0")/.."
REPORT="docs/reports/verification-run.md"
LOG_DIR="$(mktemp -d)"
declare -a NAMES RESULTS
FAILED=0

need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing required tool: $1"; MISSING=1; }; }
MISSING=0; need node; need npm; need docker; need supabase
[ "$MISSING" = "0" ] || { echo "Install the missing tools above and re-run."; exit 2; }

step() {
  local name="$1"; shift
  echo "==> $name: $*"
  if "$@" >"$LOG_DIR/$(echo "$name" | tr ' /' '__').log" 2>&1; then
    RESULTS+=("PASS"); else RESULTS+=("FAIL"); FAILED=1; fi
  NAMES+=("$name")
  tail -n 15 "$LOG_DIR/$(echo "$name" | tr ' /' '__').log" | sed 's/^/    /'
}

# Local Supabase only. Refuse to run if .env.local points anywhere but the local stack.
if [ -f .env.local ]; then
  url="$(grep -E '^NEXT_PUBLIC_SUPABASE_URL=' .env.local | head -n1 | cut -d= -f2-)"
  case "$url" in
    ""|http://127.0.0.1*|http://localhost*) ;;
    *) echo "REFUSING: .env.local NEXT_PUBLIC_SUPABASE_URL is not the local Supabase stack."; exit 3 ;;
  esac
fi

step "node version"           node -v
step "npm install"            npm install
step "lockfile present"       test -f package-lock.json
step "npm ci (clean)"         npm ci
step "prettier format"        npm run format
step "format:check"           npm run format:check
step "lint"                   npm run lint
step "typecheck"              npm run typecheck
step "unit tests (vitest)"    npm run test
step "coverage"               npm run test:coverage
step "check:boundaries"       npm run check:boundaries
step "check:migrations"       npm run check:migrations
step "check:sql (structure)"  npm run check:sql
step "check:workflows"        npm run check:workflows
step "check:wiring"           npm run check:wiring
step "check:secrets"          npm run check:secrets
step "supabase start"         npm run db:start
step "supabase db reset"      npm run db:reset
step "pgTAP (db test)"        npm run db:test
step "next build"             env NEXT_PUBLIC_APP_URL=http://localhost:3000 NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=local-anon-key-not-a-secret-0000 SUPABASE_SERVICE_ROLE_KEY=local-service-key-not-secret-0000 npm run build
step "client bundle check"    env SUPABASE_SERVICE_ROLE_KEY=local-service-key-not-secret-0000 npm run check:bundle

{
  echo "# Verification run — $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo
  echo "Machine: $(uname -sm), node $(node -v), npm $(npm -v), supabase $(supabase --version 2>/dev/null)"
  echo
  echo "| Step | Result |"; echo "|---|---|"
  for i in "${!NAMES[@]}"; do echo "| ${NAMES[$i]} | ${RESULTS[$i]} |"; done
  echo
  echo "Logs (last 40 lines per failing step):"
  for i in "${!NAMES[@]}"; do
    if [ "${RESULTS[$i]}" = "FAIL" ]; then
      echo; echo "### ${NAMES[$i]}"; echo '```'
      tail -n 40 "$LOG_DIR/$(echo "${NAMES[$i]}" | tr ' /' '__').log"; echo '```'
    fi
  done
} > "$REPORT"
echo; echo "Report written to $REPORT"
echo "Remember: commit package-lock.json and any files reformatted by 'npm run format'."
exit "$FAILED"
