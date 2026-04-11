#!/bin/bash
set -e

TARGET_UID=${LOCAL_UID:-1000}
TARGET_GID=${LOCAL_GID:-1000}
CURRENT_UID=$(id -u claude)
CURRENT_GID=$(id -g claude)

# Remap GID if needed
if [ "$TARGET_GID" != "$CURRENT_GID" ]; then
    groupmod -g "$TARGET_GID" claude
fi

# Remap UID if needed and fix ownership of home and brew prefix.
# The brew prefix is NOT bind-mounted so it must be re-chowned to the new UID
# or brew will refuse to run.
if [ "$TARGET_UID" != "$CURRENT_UID" ]; then
    usermod -u "$TARGET_UID" -o claude
    chown -R claude:claude /home/claude
    chown -R claude:claude /home/linuxbrew/.linuxbrew
fi

# Prevent API-key auth from silently overriding OAuth — Claude Code prefers
# ANTHROPIC_API_KEY over stored credentials, which breaks normal login flow.
unset ANTHROPIC_API_KEY 2>/dev/null || true

exec gosu claude "$@"
