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

# IntelliJ remote-dev-server setup
if [[ "${1:-}" == *"remote-dev-server"* ]]; then
    WATCHES=$(cat /proc/sys/fs/inotify/max_user_watches 2>/dev/null || echo 0)
    if [ "$WATCHES" -lt 524288 ]; then
        echo "WARNING: fs.inotify.max_user_watches=$WATCHES (need >=524288)"
        echo "Fix on host: echo 524288 | sudo tee /proc/sys/fs/inotify/max_user_watches"
    fi
    # Fix ownership of JetBrains directories — Docker or a previous run may
    # have created them as root, blocking socket/lock file creation.
    chown claude:claude /home/claude/.config/JetBrains 2>/dev/null || true
    mkdir -p /work/.idea-server-cache
    chown claude:claude /work/.idea-server-cache

    # Assemble authorized_keys from the host's mounted ~/.ssh/*.pub. The
    # mounted .ssh is read-only, so sshd_config points to a writable path.
    mkdir -p /home/claude/.ssh-authkeys
    : > /home/claude/.ssh-authkeys/authorized_keys
    shopt -s nullglob
    for pub in /home/claude/.ssh/*.pub; do
        cat "$pub" >> /home/claude/.ssh-authkeys/authorized_keys
    done
    shopt -u nullglob
    chown -R claude:claude /home/claude/.ssh-authkeys
    chmod 700 /home/claude/.ssh-authkeys
    chmod 600 /home/claude/.ssh-authkeys/authorized_keys
    if [ ! -s /home/claude/.ssh-authkeys/authorized_keys ]; then
        echo "ERROR: no public keys found in /home/claude/.ssh/*.pub — Gateway SSH won't work" >&2
    fi

    # Start sshd so JetBrains Gateway can connect via the SSH link.
    /usr/sbin/sshd

    cat <<'EOF'

────────────────────────────────────────────────────────────────────────
  IntelliJ remote-dev is starting. To connect from the host:

    Standalone JetBrains Gateway:
      Open the "jetbrains-gateway://..." link printed below, or paste it
      into Gateway's "Connect via Link" dialog.

    Full IntelliJ install (the gateway:// link does NOT work there):
      File → Remote Development → SSH Connection, then enter:
        Host:     localhost
        Port:     2222
        Username: claude
        Auth:     your host SSH key
        Project:  /work

  Stop the session: disconnect the client, then Ctrl-C here.
────────────────────────────────────────────────────────────────────────

EOF
fi

# If Docker socket is mounted, ensure claude can access it.
# Auto-detect the socket's GID and create/adjust a docker group to match,
# then add claude as a supplementary member.
if [ -S /var/run/docker.sock ]; then
    DOCKER_SOCK_GID=$(stat -c '%g' /var/run/docker.sock)
    if getent group docker > /dev/null 2>&1; then
        groupmod -g "$DOCKER_SOCK_GID" docker
    else
        groupadd -g "$DOCKER_SOCK_GID" docker
    fi
    usermod -aG docker claude
fi

# Mirror the host work directory path inside the container so that $PWD
# matches the real host path. This makes Docker bind mounts from
# docker-compose files work correctly — the host daemon resolves paths on
# the host filesystem, so $PWD must be a path that exists on both sides.
if [ -n "$HOST_WORK_DIR" ] && [ "$HOST_WORK_DIR" != "/work" ] && [ "$HOST_WORK_DIR" != "." ]; then
    mkdir -p "$(dirname "$HOST_WORK_DIR")"
    ln -sfn /work "$HOST_WORK_DIR"
    cd "$HOST_WORK_DIR"
fi

exec gosu claude "$@"
