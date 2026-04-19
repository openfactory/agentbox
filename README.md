# agentbox

A local Ubuntu sandbox for running coding agents (Claude Code and the [pi-coding-agent](https://github.com/pi-agent/pi) harness). Based on Ubuntu 24.04 with Homebrew, Node.js, Python, Docker CLI, and common command-line tools preinstalled. Host state — Claude Code credentials, git config, SSH keys — is shared into the container via bind mounts, so no re-authentication is needed.

Optionally, the same image can be started in IntelliJ remote-dev mode and connected to from JetBrains Gateway over SSH.

## Motivation

I wanted a consistent Linux environment for running agents against arbitrary project directories on my machine, without installing their toolchains and side effects directly on the host. Running them inside a container also gives a small amount of isolation from the rest of the system, which matters more as agents get more autonomous. This repo is the setup I use day to day.

## Intended usage

The `bin/agentbox` launcher is symlinked into `PATH` on the host. From any project directory:

```
agentbox claude   # run Claude Code against the current directory
agentbox pi       # run the pi harness instead
agentbox bash     # drop into a shell in the container
agentbox idea     # start IntelliJ remote-dev; connect from JetBrains Gateway
```

The current directory is mounted at `/work` inside the container. The container is removed on exit; host-side files persist.

## Status and scope

This is a personal project, built to scratch my own itch. It reflects my workflow, my tool choices, and the specific set of things I happen to run. I do not plan to add features beyond what I use myself, accept feature requests, or provide support. Issues and pull requests may go unanswered. If any of it is useful to you, feel free to fork it; I would not recommend depending on it.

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
just build           # base image (claude / pi / bash modes)
just build-idea      # IntelliJ variant — downloads the IDEA Ultimate tarball first
```

The first base build takes a few minutes (Linuxbrew + Node + Python + Docker CLI + other tools + Claude Code). `docker compose build` works too if you don't want to use `just`.

### Or: pull the prebuilt base image

The base image is published to GHCR on every push to `main` and on `v*` tags:

```bash
docker pull ghcr.io/openfactory/agentbox:latest
docker tag ghcr.io/openfactory/agentbox:latest agentbox   # what docker-compose.yml expects
```

The package is public, no auth needed. The IntelliJ variant is not published (licensing) — build it locally with `just build-idea`.

## Run

Either call the launcher directly, or go through docker compose:

```bash
# Launcher — current directory is mounted at /work
agentbox claude
agentbox pi
agentbox bash
agentbox idea

# Point at a different project
agentbox claude /path/to/project

# Equivalent without the launcher
WORK_DIR=/path/to/project docker compose run --rm agentbox claude
```

A mode argument is required; there is no default.

## Persistence and mounts

| Host path | Container path | Mode | Purpose |
|---|---|---|---|
| `$WORK_DIR` (default: cwd) | `/work` | rw | Project files |
| `~/.claude` | `/home/claude/.claude` | rw | Claude Code credentials, sessions, memory, settings |
| `~/.claude.json` | `/home/claude/.claude.json` | rw | Top-level Claude Code config |
| `~/.pi` | `/home/claude/.pi` | rw | pi-coding-agent state |
| `~/.gitconfig` | `/home/claude/.gitconfig` | ro | Git identity |
| `~/.ssh` | `/home/claude/.ssh` | ro | SSH keys (git push, remote hosts) |
| `./pi-ext` (repo) | `/home/claude/pi-ext` | rw | Vendored pi extensions |
| `./src` (repo) | `/home/claude/src` | rw | My own Claude Code / pi extensions (editable) |
| `/var/run/docker.sock` | `/var/run/docker.sock` | rw | Docker-outside-of-Docker — run `docker` against the host daemon |

Secrets are loaded automatically from two optional env files if they exist: `.secrets` in the repo root and `$WORK_DIR/.secrets` in the mounted project. Both are gitignored.

## IntelliJ (JetBrains Gateway over SSH)

The `idea` mode runs IntelliJ IDEA Ultimate in headless remote-dev mode inside the container. JetBrains Gateway on the host connects to it over SSH, tunneling the backend port through the SSH link. This is the path that actually works reliably — the other Gateway flows (thin-client launcher, direct TCP) are not used here.

One-time setup:

1. `just build-idea` — downloads the IDEA Ultimate tarball into `dist/` and builds the `agentbox-idea` image.
2. Ensure at least one public key exists at `~/.ssh/*.pub` on the host. The entrypoint aggregates all `*.pub` files into the container's `authorized_keys`.
3. Raise the host inotify limit (IntelliJ needs it, and the entrypoint warns otherwise):
   ```bash
   echo 524288 | sudo tee /proc/sys/fs/inotify/max_user_watches
   ```
   Make it permanent via `/etc/sysctl.d/`.
4. Install JetBrains Gateway on the host.

Each session:

```bash
cd /path/to/project
agentbox idea
```

The container starts `sshd` on port 22 (published on the host as `2222`) and launches `remote-dev-server.sh`. Two ways to connect:

- **Standalone JetBrains Gateway**: open the `jetbrains-gateway://...` link printed by the server, or paste it into Gateway's "Connect via Link" dialog.
- **Full IntelliJ install**: the `gateway://` link does **not** work here. Use *File → Remote Development → SSH Connection* and enter host `localhost`, port `2222`, user `claude`, your host SSH key, and project path `/work`.

Either way, the client SSHes into the container, discovers the backend port, and tunnels it. The first connection downloads the matching thin client; subsequent ones reuse it.

Persistence:

- **Host `~/.config/JetBrains`** — IDE config, plugins, license, and keymap. Shared with any JetBrains IDE already installed on the host.
- **`$WORK_DIR/.idea-server-cache/`** — per-project IDE system/log/index caches. Gitignored.

To stop the session, close the Gateway connection on the host and `Ctrl-C` the `agentbox idea` process in the terminal. The container is removed on exit; the caches above persist.

## Troubleshooting

- **`claude: command not found`** — rebuild the image.
- **OAuth prompt on every run** — `~/.claude.json` was auto-created as a directory on the host. Fix: `rm -rf ~/.claude.json && claude` on the host to regenerate it as a file.
- **Files in `/work` owned by root** — `LOCAL_UID`/`LOCAL_GID` in `.env` don't match your host UID/GID.
- **ssh refuses key** — host `~/.ssh` permissions are too open. Fix on host: `chmod 700 ~/.ssh && chmod 600 ~/.ssh/id_*`.
