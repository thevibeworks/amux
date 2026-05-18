import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  AGENTS,
  HOOK_CMD,
  claudeHookInstalled,
  installClaudeHook,
  claudeSettingsPath,
} from "../lib/agents";

const claude = AGENTS.claude;
const codex = AGENTS.codex;

// -- claude: buildLaunchCmd --------------------------------------------------

describe("claude buildLaunchCmd", () => {
  test("sets AMUX_SENTINEL env and exec claude", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "", []);
    expect(cmd).toContain("AMUX_SENTINEL='/tmp/s.done'");
    expect(cmd).toContain("exec claude");
  });

  test("cds to workdir when given", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "/home/user/proj", []);
    expect(cmd).toContain("cd '/home/user/proj' &&");
    expect(cmd).toContain("exec claude");
  });

  test("omits cd when workdir is empty", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "", []);
    expect(cmd).not.toContain("cd ");
  });

  test("passes --continue through", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "", ["--continue"]);
    expect(cmd).toEndWith("exec claude '--continue'");
  });

  test("passes --resume with session id through", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "", [
      "--resume",
      "abc-123",
    ]);
    expect(cmd).toContain("'--resume' 'abc-123'");
  });

  test("passes --model through", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "", [
      "--model",
      "opus",
    ]);
    expect(cmd).toContain("'--model' 'opus'");
  });

  test("passes --max-turns through", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "", [
      "--max-turns",
      "5",
    ]);
    expect(cmd).toContain("'--max-turns' '5'");
  });

  test("passes --allowedTools through", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "", [
      "--allowedTools",
      "Read,Write,Bash",
    ]);
    expect(cmd).toContain("'--allowedTools' 'Read,Write,Bash'");
  });

  test("passes multiple flags together", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "/proj", [
      "--continue",
      "--model",
      "sonnet",
      "--verbose",
    ]);
    expect(cmd).toContain("cd '/proj' &&");
    expect(cmd).toContain(
      "'--continue' '--model' 'sonnet' '--verbose'",
    );
  });

  test("shell-quotes workdir with spaces", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "/my project/dir", []);
    expect(cmd).toContain("cd '/my project/dir'");
  });

  test("shell-quotes workdir with single quotes", () => {
    const cmd = claude.buildLaunchCmd(
      "/tmp/s.done",
      "/it's a dir",
      [],
    );
    expect(cmd).toContain("cd '/it'\\''s a dir'");
  });

  test("shell-quotes args with special chars", () => {
    const cmd = claude.buildLaunchCmd("/tmp/s.done", "", [
      "--system-prompt",
      "you're a $helper",
    ]);
    expect(cmd).toContain("'you'\\''re a $helper'");
  });
});

// -- codex: buildLaunchCmd ---------------------------------------------------

describe("codex buildLaunchCmd", () => {
  test("runs codex and touches sentinel on exit", () => {
    const cmd = codex.buildLaunchCmd("/tmp/s.done", "", []);
    expect(cmd).toContain("codex");
    expect(cmd).toContain("; touch '/tmp/s.done'");
  });

  test("does not use exec (needs shell to touch sentinel after)", () => {
    const cmd = codex.buildLaunchCmd("/tmp/s.done", "", []);
    expect(cmd).not.toContain("exec ");
  });

  test("cds to workdir when given", () => {
    const cmd = codex.buildLaunchCmd("/tmp/s.done", "/home/user/api", []);
    expect(cmd).toContain("cd '/home/user/api' &&");
  });

  test("passes --full-auto through", () => {
    const cmd = codex.buildLaunchCmd("/tmp/s.done", "", ["--full-auto"]);
    expect(cmd).toContain("'--full-auto'");
  });

  test("passes --model through", () => {
    const cmd = codex.buildLaunchCmd("/tmp/s.done", "", ["--model", "o3"]);
    expect(cmd).toContain("'--model' 'o3'");
  });

  test("passes --approval-mode through", () => {
    const cmd = codex.buildLaunchCmd("/tmp/s.done", "", [
      "--approval-mode",
      "full-auto",
    ]);
    expect(cmd).toContain("'--approval-mode' 'full-auto'");
  });

  test("passes --quiet through", () => {
    const cmd = codex.buildLaunchCmd("/tmp/s.done", "", ["-q"]);
    expect(cmd).toContain("'-q'");
  });

  test("passes multiple flags with workdir", () => {
    const cmd = codex.buildLaunchCmd("/tmp/s.done", "/proj", [
      "--full-auto",
      "--model",
      "o3",
      "--quiet",
    ]);
    expect(cmd).toContain("cd '/proj' && codex");
    expect(cmd).toContain("'--full-auto' '--model' 'o3' '--quiet'");
    expect(cmd).toEndWith("; touch '/tmp/s.done'");
  });

  test("shell-quotes workdir with spaces", () => {
    const cmd = codex.buildLaunchCmd("/tmp/s.done", "/my api/v2", []);
    expect(cmd).toContain("cd '/my api/v2'");
  });
});

// -- claude: extractOutput ---------------------------------------------------

describe("claude extractOutput", () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "amux-test-extract-"));
  });
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  function writeTranscript(lines: object[]): string {
    const p = join(tmp, "transcript.jsonl");
    writeFileSync(p, lines.map((l) => JSON.stringify(l)).join("\n"));
    return p;
  }

  function writePayload(transcriptPath: string): string {
    const p = join(tmp, "payload.json");
    writeFileSync(p, JSON.stringify({ transcript_path: transcriptPath }));
    return p;
  }

  test("extracts last assistant text", () => {
    const tp = writeTranscript([
      { message: { role: "user", content: [{ type: "text", text: "hi" }] } },
      {
        message: {
          role: "assistant",
          content: [{ type: "text", text: "Hello!" }],
        },
      },
    ]);
    const pp = writePayload(tp);
    const { text, transcript } = claude.extractOutput(pp, "unused");
    expect(text).toBe("Hello!");
    expect(transcript).toBe(tp);
  });

  test("takes last assistant when multiple exist", () => {
    const tp = writeTranscript([
      {
        message: {
          role: "assistant",
          content: [{ type: "text", text: "first" }],
        },
      },
      { message: { role: "user", content: [{ type: "text", text: "more" }] } },
      {
        message: {
          role: "assistant",
          content: [{ type: "text", text: "second" }],
        },
      },
    ]);
    const pp = writePayload(tp);
    expect(claude.extractOutput(pp, "x").text).toBe("second");
  });

  test("concatenates multi-block text content", () => {
    const tp = writeTranscript([
      {
        message: {
          role: "assistant",
          content: [
            { type: "text", text: "Part A. " },
            { type: "tool_use", id: "t1", name: "Read", input: {} },
            { type: "text", text: "Part B." },
          ],
        },
      },
    ]);
    const pp = writePayload(tp);
    expect(claude.extractOutput(pp, "x").text).toBe("Part A. Part B.");
  });

  test("returns error message for missing payload", () => {
    const { text } = claude.extractOutput("/nonexistent/payload.json", "x");
    expect(text).toContain("no payload");
  });

  test("returns error message for missing transcript", () => {
    const pp = writePayload("/nonexistent/transcript.jsonl");
    const { text, transcript } = claude.extractOutput(pp, "x");
    expect(text).toContain("transcript missing");
    expect(transcript).toBe("/nonexistent/transcript.jsonl");
  });

  test("returns empty text when no assistant messages", () => {
    const tp = writeTranscript([
      { message: { role: "user", content: [{ type: "text", text: "hi" }] } },
    ]);
    const pp = writePayload(tp);
    expect(claude.extractOutput(pp, "x").text).toBe("");
  });

  test("handles malformed transcript lines gracefully", () => {
    const tp = join(tmp, "transcript.jsonl");
    writeFileSync(
      tp,
      [
        "not json",
        JSON.stringify({
          message: {
            role: "assistant",
            content: [{ type: "text", text: "ok" }],
          },
        }),
        "{broken",
      ].join("\n"),
    );
    const pp = writePayload(tp);
    expect(claude.extractOutput(pp, "x").text).toBe("ok");
  });

  test("handles assistant with empty content array", () => {
    const tp = writeTranscript([
      { message: { role: "assistant", content: [] } },
    ]);
    const pp = writePayload(tp);
    expect(claude.extractOutput(pp, "x").text).toBe("");
  });
});

// -- hooks -------------------------------------------------------------------

describe("hooks", () => {
  let tmp: string;
  let settingsFile: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "amux-test-hooks-"));
    settingsFile = join(tmp, "settings.json");
    process.env.AMUX_CLAUDE_SETTINGS = settingsFile;
  });
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
    delete process.env.AMUX_CLAUDE_SETTINGS;
  });

  test("claudeSettingsPath respects env override", () => {
    expect(claudeSettingsPath()).toBe(settingsFile);
  });

  test("reports not installed when no settings file", () => {
    expect(claudeHookInstalled()).toBe(false);
  });

  test("reports not installed for empty settings", () => {
    writeFileSync(settingsFile, "{}");
    expect(claudeHookInstalled()).toBe(false);
  });

  test("reports not installed for settings with other hooks", () => {
    writeFileSync(
      settingsFile,
      JSON.stringify({
        hooks: { Stop: [{ hooks: [{ type: "command", command: "echo done" }] }] },
      }),
    );
    expect(claudeHookInstalled()).toBe(false);
  });

  test("reports installed when hook is present", () => {
    writeFileSync(
      settingsFile,
      JSON.stringify({
        hooks: { Stop: [{ hooks: [{ type: "command", command: HOOK_CMD }] }] },
      }),
    );
    expect(claudeHookInstalled()).toBe(true);
  });

  test("installs hook into empty settings", () => {
    installClaudeHook(true);
    expect(claudeHookInstalled()).toBe(true);
    const cfg = JSON.parse(readFileSync(settingsFile, "utf-8"));
    expect(cfg.hooks.Stop).toHaveLength(1);
    expect(cfg.hooks.Stop[0].hooks[0].command).toBe(HOOK_CMD);
  });

  test("installs hook into existing settings preserving other data", () => {
    writeFileSync(
      settingsFile,
      JSON.stringify({ theme: "dark", hooks: { PreToolUse: [] } }),
    );
    installClaudeHook(true);
    const cfg = JSON.parse(readFileSync(settingsFile, "utf-8"));
    expect(cfg.theme).toBe("dark");
    expect(cfg.hooks.PreToolUse).toEqual([]);
    expect(claudeHookInstalled()).toBe(true);
  });

  test("installs hook alongside existing Stop hooks", () => {
    writeFileSync(
      settingsFile,
      JSON.stringify({
        hooks: {
          Stop: [{ hooks: [{ type: "command", command: "echo other" }] }],
        },
      }),
    );
    installClaudeHook(true);
    const cfg = JSON.parse(readFileSync(settingsFile, "utf-8"));
    expect(cfg.hooks.Stop).toHaveLength(2);
  });

  test("skips install when already present and not forced", () => {
    writeFileSync(
      settingsFile,
      JSON.stringify({
        hooks: { Stop: [{ hooks: [{ type: "command", command: HOOK_CMD }] }] },
      }),
    );
    installClaudeHook(false);
    const cfg = JSON.parse(readFileSync(settingsFile, "utf-8"));
    expect(cfg.hooks.Stop).toHaveLength(1);
  });

  test("creates parent directory if it does not exist", () => {
    const nested = join(tmp, "sub", "dir", "settings.json");
    process.env.AMUX_CLAUDE_SETTINGS = nested;
    installClaudeHook(true);
    expect(claudeHookInstalled()).toBe(true);
  });

  test("throws on invalid JSON settings", () => {
    writeFileSync(settingsFile, "not json {{{");
    expect(() => installClaudeHook(true)).toThrow("not valid JSON");
  });
});
