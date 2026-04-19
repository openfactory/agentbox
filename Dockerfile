FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
ENV LANG=en_US.UTF-8
ENV LC_ALL=en_US.UTF-8

# System dependencies for Linuxbrew and general operation
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    ca-certificates \
    curl \
    file \
    git \
    gosu \
    locales \
    openssh-client \
    procps \
    sudo \
    && locale-gen en_US.UTF-8 \
    && rm -rf /var/lib/apt/lists/*

# Docker CLI + plugins (no daemon) — for Docker-outside-of-Docker via socket mount
RUN install -m 0755 -d /etc/apt/keyrings \
    && curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc \
    && chmod a+r /etc/apt/keyrings/docker.asc \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
       https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
       > /etc/apt/sources.list.d/docker.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
       docker-ce-cli \
       docker-compose-plugin \
       docker-buildx-plugin \
    && rm -rf /var/lib/apt/lists/*

# Create claude user with passwordless sudo
# Ubuntu 24.04 ships with a default ubuntu:1000 user — remove it first.
RUN userdel -r ubuntu 2>/dev/null || true \
    && groupmod -n claude ubuntu 2>/dev/null || groupadd -f -g 1000 claude \
    && useradd -m -u 1000 -g claude -s /bin/bash claude \
    && echo "claude ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/claude \
    && chmod 0440 /etc/sudoers.d/claude

# Install Linuxbrew as the claude user (required by Homebrew's installer)
USER claude
RUN NONINTERACTIVE=1 /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

# Bake brew env vars into the image so brew is on PATH for every user/shell
# without sourcing shellenv in .bashrc.
ENV HOMEBREW_PREFIX=/home/linuxbrew/.linuxbrew
ENV HOMEBREW_CELLAR=/home/linuxbrew/.linuxbrew/Cellar
ENV HOMEBREW_REPOSITORY=/home/linuxbrew/.linuxbrew/Homebrew
ENV PATH=${HOMEBREW_PREFIX}/bin:${HOMEBREW_PREFIX}/sbin:${PATH}
ENV HOMEBREW_NO_ANALYTICS=1
ENV HOMEBREW_NO_AUTO_UPDATE=1

# Install runtimes (separate layer for caching)
RUN brew install node@22 python@3.12 uv \
    && brew link --overwrite node@22 \
    && brew link --overwrite python@3.12 \
    && brew cleanup --prune=all

# Install CLI tools
RUN brew install \
    bat \
    curl \
    fd \
    fzf \
    gh \
    jq \
    ripgrep \
    tree \
    just \
    && brew cleanup --prune=all

# Install agent harnesses
RUN npm install -g @mariozechner/pi-coding-agent

# Install @playwright/cli and headless Chromium for the bowser skill.
# See pi-ext/.pi/skills/bowser/SKILL.md.
RUN npm install -g @playwright/cli@latest

# System libs (libnss3, libatk, libdrm, libgbm, etc.) must be installed as root.
# Browser binaries go to a shared path so any user in the container finds them.
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright-browsers
USER root
RUN npx -y playwright@latest install-deps chromium \
    && mkdir -p /opt/playwright-browsers \
    && chown claude:claude /opt/playwright-browsers
USER claude
# playwright-cli bundles its own playwright-core; install the browser through
# the CLI itself — npx playwright install uses a different version (mismatch).
RUN playwright-cli install-browser chrome-for-testing

# Install Claude Code via the official native installer.
# npm install is deprecated upstream; Homebrew Cask is macOS-only.
RUN curl -fsSL https://claude.ai/install.sh | bash
ENV PATH=/home/claude/.local/bin:${PATH}

# Wrapper: when no project-level .playwright/cli.config.json exists, fall back
# to container defaults: chromium browser + chromiumSandbox:false (required in
# Docker — no userns support for the zygote sandbox).
# Lives in .local/bin which leads PATH (see line above), so it shadows the
# brew binary transparently.
RUN mkdir -p /home/claude/.config/playwright-cli /home/claude/.local/bin \
    && echo '{"browser":{"browserName":"chromium","launchOptions":{"headless":true,"chromiumSandbox":false}}}' \
       > /home/claude/.config/playwright-cli/defaults.json \
    && printf '#!/bin/bash\n# Inject container defaults when no project config is present.\nif [[ -f ".playwright/cli.config.json" ]] || [[ "$*" == *"--config"* ]]; then\n  exec "${HOMEBREW_PREFIX}/bin/playwright-cli" "$@"\nelse\n  exec "${HOMEBREW_PREFIX}/bin/playwright-cli" --config "/home/claude/.config/playwright-cli/defaults.json" "$@"\nfi\n' \
       > /home/claude/.local/bin/playwright-cli \
    && chmod +x /home/claude/.local/bin/playwright-cli
# Disable background auto-updater — updates disappear on image rebuild anyway.
ENV DISABLE_AUTOUPDATER=1

# Prepare work directory
USER root
RUN mkdir -p /work && chown claude:claude /work

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

WORKDIR /work
ENTRYPOINT ["/entrypoint.sh"]
CMD ["claude"]
