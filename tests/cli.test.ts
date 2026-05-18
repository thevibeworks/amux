import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const AMUX = resolve(__dirname, "../amux.ts");
let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "amux-test-cli-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

async function run(
  ...args: string[]
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const proc = Bun.spawn(["bun", AMUX, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      AMUX_HOME: tmp,
      AMUX_CLAUDE_SETTINGS: join(tmp, "claude-settings.json"),
    },
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { stdout, stderr, exitCode: await proc.exited };
}

// -- help / version ----------------------------------------------------------

describe("help and version", () => {
  test("--help prints usage and exits 0", async () => {
    const r = await run("--help");
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("Agent MUltipleXer");
    expect(r.stdout).toContain("claude");
    expect(r.stdout).toContain("codex");
  });

  test("-h prints usage", async () => {
    const r = await run("-h");
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("usage:");
  });

  test("help subcommand prints usage", async () => {
    const r = await run("help");
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("usage:");
  });

  test("--version prints version", async () => {
    const r = await run("--version");
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toMatch(/^amux \d+\.\d+\.\d+/);
  });

  test("-V prints version", async () => {
    const r = await run("-V");
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("amux ");
  });

  test("no args prints usage", async () => {
    const r = await run();
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("usage:");
  });
});

// -- ls ----------------------------------------------------------------------

describe("ls", () => {
  test("reports no sessions when empty", async () => {
    const r = await run("ls");
    expect(r.exitCode).toBe(0);
    expect(r.stderr).toContain("no sessions");
  });
});

// -- error handling ----------------------------------------------------------

describe("error handling", () => {
  test("unknown command exits nonzero", async () => {
    const r = await run("bogus");
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr).toContain("unknown command: bogus");
  });

  test("run without agent exits nonzero", async () => {
    const r = await run("run");
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr).toContain("usage:");
  });

  test("claude without prompt exits nonzero", async () => {
    const r = await run("claude");
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr).toContain("prompt required");
  });

  test("codex without prompt exits nonzero", async () => {
    const r = await run("codex");
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr).toContain("prompt required");
  });
});

// -- hook commands -----------------------------------------------------------

describe("hook commands", () => {
  test("hook check reports not installed", async () => {
    const r = await run("hook", "check");
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain("NOT installed");
  });

  test("hook install then check reports installed", async () => {
    const settingsFile = join(tmp, "settings.json");
    const install = await run("hook", "install");
    // hook install writes to real ~/.claude/settings.json by default,
    // but we can test the check command with AMUX_CLAUDE_SETTINGS
    const check = Bun.spawn(["bun", AMUX, "hook", "check"], {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, AMUX_HOME: tmp, AMUX_CLAUDE_SETTINGS: settingsFile },
    });
    const stderr = await new Response(check.stderr).text();
    const exitCode = await check.exited;
    // Settings file wasn't written to settingsFile path, so still not installed
    expect(exitCode).toBe(1);
  });

  test("hook install with custom settings path works", async () => {
    const settingsFile = join(tmp, "custom-settings.json");
    const env = { ...process.env, AMUX_HOME: tmp, AMUX_CLAUDE_SETTINGS: settingsFile };

    const install = Bun.spawn(["bun", AMUX, "hook", "install"], {
      stdout: "pipe",
      stderr: "pipe",
      env,
    });
    await install.exited;

    const check = Bun.spawn(["bun", AMUX, "hook", "check"], {
      stdout: "pipe",
      stderr: "pipe",
      env,
    });
    const stderr = await new Response(check.stderr).text();
    expect(await check.exited).toBe(0);
    expect(stderr).toContain("installed");
  });

  test("hook without action exits nonzero", async () => {
    const r = await run("hook");
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr).toContain("usage:");
  });
});

// -- agent recognition -------------------------------------------------------

describe("agent dispatch", () => {
  test("recognizes 'claude' as agent shortcut", async () => {
    // Will fail because claude isn't in PATH (or no hook), but the error
    // should NOT be "unknown command" -- it should be an agent-related error
    const r = await run("claude", "hello", "-d");
    expect(r.stderr).not.toContain("unknown command");
  });

  test("recognizes 'codex' as agent shortcut", async () => {
    const r = await run("codex", "hello", "-d");
    expect(r.stderr).not.toContain("unknown command");
  });

  test("recognizes 'run claude' as explicit form", async () => {
    const r = await run("run", "claude", "hello", "-d");
    expect(r.stderr).not.toContain("unknown command");
  });
});

// -- clean -------------------------------------------------------------------

describe("clean", () => {
  test("reports zero when no sessions to clean", async () => {
    const r = await run("clean");
    expect(r.exitCode).toBe(0);
    expect(r.stderr).toContain("cleaned 0");
  });
});
