#!/usr/bin/env bash
# Fetch only the files needed to run upstream pi extensions via `pi -e`.
# Re-run to pull latest main.
set -euo pipefail
cd "$(dirname "$0")"

REPO="disler/pi-vs-claude-code"
REF="main"

curl -fsSL "https://codeload.github.com/${REPO}/tar.gz/refs/heads/${REF}" \
  | tar -xz --strip-components=1 \
      "pi-vs-claude-code-${REF}/extensions" \
      "pi-vs-claude-code-${REF}/.pi" \
      "pi-vs-claude-code-${REF}/package.json" \
      "pi-vs-claude-code-${REF}/TOOLS.md" \
      "pi-vs-claude-code-${REF}/THEME.md" \
      "pi-vs-claude-code-${REF}/RESERVED_KEYS.md"

# Mirror themes into ~/.pi/agent/themes/ — the path pi's getCustomThemesDir()
# returns. This makes them globally discoverable regardless of cwd.
mkdir -p "${HOME}/.pi/agent/themes"
cp -f .pi/themes/*.json "${HOME}/.pi/agent/themes/"
echo "Synced $(ls .pi/themes/*.json | wc -l) themes into ~/.pi/agent/themes/"

echo "Fetched upstream extensions from ${REPO}@${REF}"
echo "Next: run 'npm install' inside the container at /home/claude/pi-ext"
