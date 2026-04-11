---
name: browser
description: Browser automation using playwright-cli. Use for web scraping, UI testing, screenshots, form filling, login flows, and multi-tab navigation. Supports headless (default, in-container Chromium) and headed mode (CDP attach to a visible host browser). Keywords - browser, playwright, headless, screenshot, scrape, click, fill, navigate, test, CDP.
allowed-tools: Bash
---

# Browser Skill

## Overview

This skill drives a browser via `playwright-cli` — a token-efficient CLI for Playwright that avoids loading large accessibility trees or tool schemas into context. Two modes are supported:

| Mode | When to use | How |
|---|---|---|
| **Headless** (default) | Any automated task where the user doesn't need to watch | No config needed — the agentbox wrapper applies container defaults automatically |
| **Headed / CDP** | Debugging, demo, interacting with a browser the user already has open | User launches Chrome with `--remote-debugging-port=9222`; attach via `playwright-cli attach --cdp` |

---

## Mode 1 — Headless (default)

No setup required. The container wrapper automatically uses the built-in headless Chromium with sandboxing disabled (required inside Docker). Just open and go.

### Minimal workflow

```bash
# 1. Open — always use a named session derived from the task
playwright-cli -s=<name> open <url> --persistent

# 2. Inspect — get element refs for interaction
playwright-cli -s=<name> snapshot

# 3. Interact
playwright-cli -s=<name> click <ref>
playwright-cli -s=<name> fill <ref> "text"
playwright-cli -s=<name> press Enter

# 4. Capture
playwright-cli -s=<name> screenshot
playwright-cli -s=<name> screenshot --filename=result.png --full-page

# 5. Always close when done
playwright-cli -s=<name> close
```

### Session naming

Derive a short kebab-case name from the task. The session persists cookies and localStorage between calls.

```
"test the login form on myapp.com"  → -s=myapp-login
"scrape pricing from shop.example"  → -s=shop-pricing
"take a screenshot of the homepage" → -s=homepage-shot
```

### Viewport

Set before opening, not after:

```bash
PLAYWRIGHT_MCP_VIEWPORT_SIZE=1440x900 playwright-cli -s=<name> open <url> --persistent
```

---

## Mode 2 — Headed (CDP attach to host browser)

Use when the user wants to see the browser, or when you need to interact with a browser session they already have open (logged-in state, extensions, etc.).

### Step 1 — User starts Chrome on the host

The user runs this **on their host machine** (outside the container):

```bash
# Linux / macOS (Chromium)
chromium \
  --remote-debugging-port=9222 \
  --remote-debugging-address=127.0.0.1 \
  --user-data-dir=/tmp/agentbox-cdp

# macOS (Google Chrome)
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --remote-debugging-port=9222 \
  --remote-debugging-address=127.0.0.1 \
  --user-data-dir=/tmp/agentbox-cdp
```

Chrome on Linux ignores `--remote-debugging-address=0.0.0.0`, so use socat to bridge to the Docker bridge:

```bash
# Bridge Chrome's loopback debug port to the external interface
socat TCP-LISTEN:9222,fork,reuseaddr TCP:127.0.0.1:9222
```

Note: socat must bind to the Docker bridge IP. Check with `ip addr show docker0` or `ip addr show eth0` on the host. socat will listen on that interface's IP (e.g., `172.21.0.1`).

### Step 2 — Find the bridge IP and verify connectivity

```bash
# Inside the container — find the bridge IP
BRIDGE_IP=$(grep '172\.' /etc/hosts | grep -v '172.21.0.2' | awk '{print $1}')
# Or check arp table:
cat /proc/net/arp | grep eth0 | awk '{print $1}'

# Verify CDP is reachable
echo "Bridge IP: $BRIDGE_IP"
curl -sS http://$BRIDGE_IP:9222/json/version
```

### Step 3 — Attach to the browser

Use the `attach --cdp` command directly (the wrapper's config file approach does NOT work due to internal defaults):

```bash
# Use the actual playwright-cli binary (not the wrapper)
${HOMEBREW_PREFIX}/bin/playwright-cli attach --cdp http://$BRIDGE_IP:9222

# Then navigate
goto https://myapp.com
snapshot
```

> **Important:** The wrapper script (`/home/claude/.local/bin/playwright-cli`) uses a default config that forces headless. Always use `${HOMEBREW_PREFIX}/bin/playwright-cli` directly for CDP.

> **Note:** CDP attaches to the browser's existing context. It reuses whatever tabs are open. Cookies and login state are preserved.

---

## Quick Reference

### Navigation
```bash
playwright-cli -s=<n> open [url]                  # launch browser, optional initial URL
playwright-cli -s=<n> goto <url>                  # navigate in existing session
playwright-cli -s=<n> go-back
playwright-cli -s=<n> go-forward
playwright-cli -s=<n> reload
```

### Inspection
```bash
playwright-cli -s=<n> snapshot                    # full-page YAML with element refs
playwright-cli -s=<n> snapshot <selector>          # partial snapshot rooted at element
playwright-cli -s=<n> snapshot --depth=3           # limit tree depth
playwright-cli -s=<n> screenshot                   # viewport PNG (saved to .playwright-cli/)
playwright-cli -s=<n> screenshot --full-page
playwright-cli -s=<n> screenshot --filename=out.png
playwright-cli -s=<n> screenshot <ref>             # screenshot a specific element
```

### Interaction
```bash
playwright-cli -s=<n> click <ref>
playwright-cli -s=<n> dblclick <ref>
playwright-cli -s=<n> fill <ref> "text"            # clear + type into input
playwright-cli -s=<n> type "text"                  # type at cursor without clearing
playwright-cli -s=<n> press Enter                  # key name: Enter, Tab, Escape, ArrowDown …
playwright-cli -s=<n> hover <ref>
playwright-cli -s=<n> select <ref> "option value"
playwright-cli -s=<n> check <ref>
playwright-cli -s=<n> uncheck <ref>
playwright-cli -s=<n> drag <startRef> <endRef>
playwright-cli -s=<n> upload <filepath>
```

### Mouse / keyboard
```bash
playwright-cli -s=<n> mousemove <x> <y>
playwright-cli -s=<n> mousedown
playwright-cli -s=<n> mouseup
playwright-cli -s=<n> mousewheel <dx> <dy>
playwright-cli -s=<n> keydown <key>
playwright-cli -s=<n> keyup <key>
```

### Tabs
```bash
playwright-cli -s=<n> tab-list
playwright-cli -s=<n> tab-new [url]
playwright-cli -s=<n> tab-select <index>
playwright-cli -s=<n> tab-close [index]
```

### Storage
```bash
playwright-cli -s=<n> state-save [filename]        # dump auth/cookie state to file
playwright-cli -s=<n> state-load <filename>        # restore saved state
playwright-cli -s=<n> cookie-list
playwright-cli -s=<n> cookie-get <name>
playwright-cli -s=<n> cookie-set <name> <value>
playwright-cli -s=<n> cookie-delete <name>
playwright-cli -s=<n> cookie-clear
playwright-cli -s=<n> localstorage-list
playwright-cli -s=<n> localstorage-get <key>
playwright-cli -s=<n> localstorage-set <key> <value>
playwright-cli -s=<n> localstorage-delete <key>
playwright-cli -s=<n> localstorage-clear
playwright-cli -s=<n> sessionstorage-list
```

### Network / DevTools
```bash
playwright-cli -s=<n> network                      # list requests since page load
playwright-cli -s=<n> console                      # list console messages
playwright-cli -s=<n> console error               # filter by level: log|info|warn|error
playwright-cli -s=<n> route <pattern>              # mock requests matching URL pattern
playwright-cli -s=<n> route-list
playwright-cli -s=<n> unroute [pattern]
playwright-cli -s=<n> network-state-set offline
playwright-cli -s=<n> run-code "await page.title()"
playwright-cli -s=<n> tracing-start
playwright-cli -s=<n> tracing-stop
playwright-cli -s=<n> video-start [filename]
playwright-cli -s=<n> video-stop
playwright-cli -s=<n> pdf                          # save page as PDF (headless only)
```

### Session management
```bash
playwright-cli list                                # list all open sessions
playwright-cli close-all                           # close all sessions
playwright-cli kill-all                            # force-kill stale/zombie sessions
playwright-cli -s=<n> close                        # close specific session
playwright-cli -s=<n> delete-data                 # wipe session profile (cookies, storage)
```

---

## Working with element refs

`snapshot` returns a YAML tree where every interactive element has a `[ref=eN]` tag. Use that ref in subsequent commands — it's more reliable than CSS selectors for dynamic pages.

```bash
playwright-cli -s=checkout snapshot
# Output includes:
#   - button "Add to cart" [ref=e14] [cursor=pointer]

playwright-cli -s=checkout click e14
```

If a ref becomes stale (page changed), run `snapshot` again to get fresh refs.

---

## Common patterns

### Login and persist session
```bash
playwright-cli -s=myapp-auth open https://myapp.com/login --persistent
playwright-cli -s=myapp-auth snapshot
playwright-cli -s=myapp-auth fill e3 "user@example.com"
playwright-cli -s=myapp-auth fill e4 "password"
playwright-cli -s=myapp-auth click e5          # submit button
playwright-cli -s=myapp-auth state-save myapp-auth.json
playwright-cli -s=myapp-auth close
# Next session: state-load myapp-auth.json to skip login
```

### Multi-tab workflow
```bash
playwright-cli -s=research open https://site-a.com
playwright-cli -s=research tab-new https://site-b.com
playwright-cli -s=research tab-list
playwright-cli -s=research tab-select 0       # switch back to first tab
playwright-cli -s=research snapshot
playwright-cli -s=research close
```

### Mock an API response
```bash
playwright-cli -s=test open https://myapp.com
playwright-cli -s=test route "*/api/prices*"  # subsequent requests to this pattern return 200 {}
playwright-cli -s=test goto https://myapp.com/products
playwright-cli -s=test snapshot
playwright-cli -s=test unroute
playwright-cli -s=test close
```

### Capture full-page screenshot
```bash
playwright-cli -s=shot open https://example.com
playwright-cli -s=shot screenshot --full-page --filename=full.png
playwright-cli -s=shot close
```

---

## Troubleshooting

**Stale sessions after a crash** — sessions can get stuck if the container is restarted mid-task:
```bash
playwright-cli kill-all
```

**Browser still shows headless (`headed: false`)** — The `playwright-cli.json` config file approach doesn't work due to the wrapper's internal defaults. Use the `attach --cdp` command instead:
```bash
${HOMEBREW_PREFIX}/bin/playwright-cli attach --cdp http://$BRIDGE_IP:9222
```

**CDP attach fails (`ECONNREFUSED`)** — check socat is running on the host and binding to the correct interface:
```bash
# On host: check what socat is listening on
ss -tlnp | grep socat

# Inside container: verify connectivity
BRIDGE_IP=$(grep '172\.' /etc/hosts | grep -v '172.21.0.2' | awk '{print $1}')
curl -sS http://$BRIDGE_IP:9222/json/version
```

**`Invalid URL` error during attach** — ensure the CDP endpoint is a valid HTTP URL (not a ws:// WebSocket URL):
```bash
# Correct:
playwright-cli attach --cdp http://172.21.0.1:9222
# Not:
playwright-cli attach --cdp ws://172.21.0.1:9222/...
```

**CDP shows wrong page / unexpected context** — CDP attaches to whatever is the current tab in the browser. Close unrelated tabs on the host before attaching.

**Screenshot path denied** — screenshots must be saved within the session's working directory tree. Use a relative path or omit `--filename` to let the CLI pick a name in `.playwright-cli/`.
