import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { createInterface } from "node:readline";
import { txCapture, txSendKeys } from "./tmux";

// -- types -------------------------------------------------------------------

export interface AgentAdapter {
  readonly name: string;
  readonly command: string;
  setupHooks(): Promise<void>;
  checkHooks(): boolean;
  buildLaunchCmd(
    sentinel: string,
    workdir: string,
    extraArgs: string[],
  ): string;
  preSend(tmuxSession: string, readyWait: number): Promise<void>;
  waitForCompletion(
    sentinel: string,
    timeout: number,
    tmuxSession: string,
  ): Promise<boolean>;
  extractOutput(
    payloadPath: string,
    tmuxSession: string,
  ): { text: string; transcript: string };
}

// -- shell helpers -----------------------------------------------------------

function sq(s: string): string {
  return "'" + s.replace(/'/g, "'\\''") + "'";
}

async function pollFile(path: string, timeoutSec: number): Promise<boolean> {
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    if (existsSync(path)) return true;
    await Bun.sleep(300);
  }
  return false;
}

// -- hooks -------------------------------------------------------------------

export function claudeSettingsPath(): string {
  return (
    process.env.AMUX_CLAUDE_SETTINGS ??
    join(homedir(), ".claude", "settings.json")
  );
}

export const HOOK_CMD =
  'if [ -n "$AMUX_SENTINEL" ]; then ' +
  'cat > "$AMUX_SENTINEL.json"; ' +
  'touch "$AMUX_SENTINEL"; ' +
  "fi";

export function claudeHookInstalled(): boolean {
  if (!existsSync(claudeSettingsPath())) return false;
  try {
    const cfg = JSON.parse(readFileSync(claudeSettingsPath(), "utf-8"));
    for (const group of cfg.hooks?.Stop ?? [])
      for (const h of group.hooks ?? [])
        if (h.command === HOOK_CMD) return true;
  } catch {}
  return false;
}

export function installClaudeHook(force = false): void {
  const settingsFile = claudeSettingsPath();
  const dir = dirname(settingsFile);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

  let cfg: Record<string, unknown> = {};
  if (existsSync(settingsFile)) {
    try {
      cfg = JSON.parse(readFileSync(settingsFile, "utf-8"));
    } catch {
      throw new Error(
        `${settingsFile} is not valid JSON; refusing to modify`,
      );
    }
  }
  if (!force && claudeHookInstalled()) return;

  const hooks = (cfg.hooks ?? {}) as Record<string, unknown[]>;
  const stop = (hooks.Stop ?? []) as unknown[];
  stop.push({ hooks: [{ type: "command", command: HOOK_CMD }] });
  hooks.Stop = stop;
  cfg.hooks = hooks;

  writeFileSync(settingsFile, JSON.stringify(cfg, null, 2) + "\n");
  process.stderr.write(`amux: Stop hook installed in ${settingsFile}\n`);
  process.stderr.write(
    "amux: gated on $AMUX_SENTINEL -- no effect on normal sessions\n",
  );
}

async function ensureClaudeHook(): Promise<void> {
  if (claudeHookInstalled()) return;

  process.stderr.write("amux: Claude Stop hook not installed\n");
  process.stderr.write(
    "amux: gated on $AMUX_SENTINEL -- no effect on normal sessions\n",
  );

  if (process.stdin.isTTY) {
    const answer = await new Promise<string>((resolve) => {
      const rl = createInterface({
        input: process.stdin,
        output: process.stderr,
      });
      rl.question("Install it now? [Y/n] ", (a) => {
        rl.close();
        resolve(a.trim().toLowerCase());
      });
    });
    if (answer && answer !== "y") throw new Error("hook installation declined");
  }

  installClaudeHook();
  process.stderr.write(
    "amux: if first run hangs: run `claude`, /hooks, acknowledge, exit, retry\n",
  );
}

// -- claude ------------------------------------------------------------------

class ClaudeAdapter implements AgentAdapter {
  readonly name = "claude";
  readonly command = "claude";

  async setupHooks(): Promise<void> {
    await ensureClaudeHook();
  }

  checkHooks(): boolean {
    return claudeHookInstalled();
  }

  buildLaunchCmd(
    sentinel: string,
    workdir: string,
    extraArgs: string[],
  ): string {
    const parts = [`export AMUX_SENTINEL=${sq(sentinel)} &&`];
    if (workdir) parts.push(`cd ${sq(workdir)} &&`);
    parts.push("exec", this.command);
    for (const a of extraArgs) parts.push(sq(a));
    return parts.join(" ");
  }

  async preSend(_tmuxSession: string, readyWait: number): Promise<void> {
    await Bun.sleep(readyWait * 1000);
  }

  async waitForCompletion(sentinel: string, timeout: number): Promise<boolean> {
    return pollFile(sentinel, timeout);
  }

  extractOutput(
    payloadPath: string,
  ): { text: string; transcript: string } {
    if (!existsSync(payloadPath))
      return { text: "(hook fired but no payload)", transcript: "" };

    let hookData: { transcript_path?: string };
    try {
      hookData = JSON.parse(readFileSync(payloadPath, "utf-8"));
    } catch (e) {
      return { text: `(payload unreadable: ${e})`, transcript: "" };
    }

    const tp = hookData.transcript_path ?? "";
    if (!existsSync(tp))
      return { text: `(transcript missing: ${tp})`, transcript: tp };

    let lastAssistant: { content?: { type: string; text?: string }[] } | null =
      null;
    for (const line of readFileSync(tp, "utf-8").split("\n")) {
      try {
        const entry = JSON.parse(line);
        if (entry.message?.role === "assistant") lastAssistant = entry.message;
      } catch {}
    }

    if (!lastAssistant) return { text: "", transcript: tp };

    const text = (lastAssistant.content ?? [])
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("");
    return { text, transcript: tp };
  }
}

// -- codex -------------------------------------------------------------------

class CodexAdapter implements AgentAdapter {
  readonly name = "codex";
  readonly command = "codex";

  async setupHooks(): Promise<void> {}
  checkHooks(): boolean {
    return true;
  }

  buildLaunchCmd(
    sentinel: string,
    workdir: string,
    extraArgs: string[],
  ): string {
    const parts = [`export AMUX_SENTINEL=${sq(sentinel)} &&`];
    if (workdir) parts.push(`cd ${sq(workdir)} &&`);
    parts.push(this.command);
    for (const a of extraArgs) parts.push(sq(a));
    parts.push(`; touch ${sq(sentinel)}`);
    return parts.join(" ");
  }

  async preSend(tmuxSession: string, readyWait: number): Promise<void> {
    // Codex shows a trust prompt, then loads MCP servers before accepting input.
    // Wait for trust prompt to render, dismiss it, then wait for the REPL.
    const deadline = Date.now() + readyWait * 2000;
    // Phase 1: wait for trust prompt, then dismiss
    await Bun.sleep(Math.min(readyWait * 500, 4000));
    txSendKeys(tmuxSession, "Enter");
    // Phase 2: poll until the input prompt appears (› marker after the welcome box)
    let sawWelcome = false;
    while (Date.now() < deadline) {
      const pane = txCapture(tmuxSession);
      if (pane.includes("OpenAI Codex")) sawWelcome = true;
      if (sawWelcome && (pane.includes("MCP startup incomplete") || pane.includes("gpt-"))) break;
      await Bun.sleep(500);
    }
    // Extra settle time for MCP init noise
    await Bun.sleep(2000);
  }

  async waitForCompletion(
    sentinel: string,
    timeout: number,
    tmuxSession: string,
  ): Promise<boolean> {
    const deadline = Date.now() + timeout * 1000;
    const idleMs = Number(process.env.AMUX_CODEX_IDLE ?? "20") * 1000;
    let lastContent = "";
    let idleSince = Date.now();

    while (Date.now() < deadline) {
      if (existsSync(sentinel)) return true;
      const content = txCapture(tmuxSession);
      if (content !== lastContent) {
        lastContent = content;
        idleSince = Date.now();
      } else if (Date.now() - idleSince > idleMs) {
        return true;
      }
      await Bun.sleep(500);
    }
    return false;
  }

  extractOutput(
    _payloadPath: string,
    tmuxSession: string,
  ): { text: string; transcript: string } {
    return { text: txCapture(tmuxSession).trim(), transcript: "" };
  }
}

// -- registry ----------------------------------------------------------------

export const AGENTS: Record<string, AgentAdapter> = {
  claude: new ClaudeAdapter(),
  codex: new CodexAdapter(),
};
