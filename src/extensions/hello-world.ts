/**
 * hello-world — Minimal extension template.
 *
 * Registers a `/hello` command and a session_start notification to prove
 * the extension loaded. Use as a starting point for your own extensions.
 *
 * Usage:
 *   pi -e /home/claude/src/hello-world.ts           # ad-hoc
 *   pi install /home/claude/src/hello-world.ts      # persistent global
 *   pi install -l /home/claude/src/hello-world.ts   # persistent project-local
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	pi.on("session_start", async (_event, ctx) => {
		if (!ctx.hasUI) return;
		ctx.ui.notify("hello-world extension loaded", "info");
	});

	pi.registerCommand("hello", {
		description: "Say hello",
		handler: async (args, ctx) => {
			if (!ctx.hasUI) return;
			const name = args.trim() || "world";
			ctx.ui.notify(`Hello, ${name}!`, "success");
		},
	});
}