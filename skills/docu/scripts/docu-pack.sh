#!/usr/bin/env bash
set -euo pipefail

task="${*:-general continuity}"
max_items="${DOCU_MAX_ITEMS:-10}"

if [[ -n "${DOCU_BIN:-}" ]]; then
  exec ${DOCU_BIN} pack --task "$task" --max-items "$max_items"
fi

if command -v docu >/dev/null 2>&1; then
  exec docu pack --task "$task" --max-items "$max_items"
fi

repo_root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
local_docu="${repo_root}/docu"

if [[ -x "${local_docu}" ]]; then
  exec "${local_docu}" pack --task "$task" --max-items "$max_items"
fi

printf '%s\n' "Could not find a docu CLI. Install docu or set DOCU_BIN to the executable." >&2
exit 1
