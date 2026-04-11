# agentbox

A local Ubuntu sandbox for running Claude Code (and other agent harnesses). Based on Ubuntu 24.04 with Homebrew, Node.js, Python, and common CLI tools preinstalled. Claude Code auth and state are shared with the host via bind mounts — no re-login needed.

## Prerequisites

- Docker + docker compose
- Claude Code authenticated on the host (`~/.claude/.credentials.json` must exist — run `claude` once on the host first)
- `~/.claude.json` must exist as a **file** on the host. If it does not, run `touch ~/.claude.json` before the first `docker compose run` — otherwise Docker auto-creates it as a directory and breaks Claude Code.

## Setup

```bash
cp .env.example .env
# Edit .env if your UID/GID differ from 1000 (check with: id -u && id -g)
```

## Build

```bash
docker compose build
```

The first build takes a few minutes (Linuxbrew + Node + Python + CLI tools + Claude Code).

## Run

```bash
# Use the current directory as /work (default)
docker compose run --rm agentbox

# Or point at a specific project
WORK_DIR=/path/to/project docker compose run --rm agentbox

# Start a shell instead of Claude Code
docker compose run --rm agentbox bash
```

## Persistence

| Host path | Container path | Mode | Purpose |
|---|---|---|---|
| `~/.claude` | `/home/claude/.claude` | read-write | Auth credentials, sessions, memory, settings |
| `~/.claude.json` | `/home/claude/.claude.json` | read-write | Top-level Claude Code config |
| `~/.gitconfig` | `/home/claude/.gitconfig` | read-only | Git identity |
| `~/.ssh` | `/home/claude/.ssh` | read-only | SSH keys for git push, etc. |
| `$WORK_DIR` | `/work` | read-write | Project files |

## Troubleshooting

- **`claude: command not found`** — rebuild the image.
- **OAuth prompt on every run** — `~/.claude.json` was auto-created as a directory on the host. Fix: `rm -rf ~/.claude.json && claude` on the host to regenerate it as a file.
- **Files in `/work` owned by root** — `LOCAL_UID`/`LOCAL_GID` in `.env` don't match your host UID/GID.
- **ssh refuses key** — host `~/.ssh` permissions are too open. Fix on host: `chmod 700 ~/.ssh && chmod 600 ~/.ssh/id_*`.

## Extending

To add another agent harness, add a new service to `docker-compose.yml` that reuses the same image and overrides `command`:

```yaml
services:
  other-harness:
    image: agentbox
    build: .
    command: ["other-harness-binary"]
    volumes: # same volume block
    ...
```
