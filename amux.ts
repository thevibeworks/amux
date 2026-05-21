#!/usr/bin/env bun

import { resolve } from "node:path";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import { txExists, txCapture, txSendPrompt, txNewSession, txKill } from "./lib/tmux";
import * as session from "./lib/session";
import { AGENTS, installClaudeHook, claudeHookInstalled, claudeSettingsPath } from "./lib/agents";

const VERSION = "0.1.0";

// -- output ------------------------------------------------------------------

function info(msg: string): void {
  process.stderr.write(`amux: ${msg}\n`);
}
function die(msg: string, code = 1): never {
  process.stderr.write(`amux: error: ${msg}\n`);
  process.exit(code);
}

// -- run ---------------------------------------------------------------------

interface RunOpts {
  agent: string;
  prompt: string;
  workdir: string;
  extraArgs: string[];
  verbose: boolean;
  readyWait: number;
  timeout: number;
  detach: boolean;
  format: "text" | "json";
}

async function tailPane(sess: string, signal: AbortSignal): Promise<void> {
  let last = "";
  while (!signal.aborted) {
    const out = txCapture(sess);
    if (out !== last) {
      process.stderr.write(`\x1b[2J\x1b[H${out}`);
      last = out;
    }
    await Bun.sleep(300);
  }
}

async function runAgent(opts: RunOpts): Promise<number> {
  const adapter = AGENTS[opts.agent];
  if (!adapter) die(`unknown agent: ${opts.agent}  (available: ${Object.keys(AGENTS).join(", ")})`);
  if (!Bun.which(adapter.command)) die(`'${adapter.command}' not found in PATH`);

  await adapter.setupHooks();

  const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const sid = `${opts.agent}-${ts}-${process.pid}`;
  const tmuxName = `amux-${sid}`;
  const sentinel = `${tmpdir()}/amux-${sid}.done`;
  const payload = `${sentinel}.json`;
  const workdir = opts.workdir ? resolve(opts.workdir) : process.cwd();

  const sess = session.createSession({
    id: sid,
    agent: opts.agent,
    prompt: opts.prompt,
    workdir,
    tmuxSession: tmuxName,
    extraArgs: opts.extraArgs,
  });
  session.save(sess);

  try {
    txNewSession(tmuxName, adapter.buildLaunchCmd(sentinel, workdir, opts.extraArgs));
  } catch (e: unknown) {
    sess.status = "failed";
    sess.error = e instanceof Error ? e.message : String(e);
    session.save(sess);
    die(`tmux session failed: ${sess.error}`);
  }

  sess.status = "running";
  session.save(sess);

  if (opts.detach) {
    info(`session ${sid} running in background`);
    info(`  attach : amux attach ${sid}`);
    info(`  output : amux output ${sid}`);
    info(`  kill   : amux kill ${sid}`);
    return 0;
  }

  const ac = new AbortController();
  const tailPromise = opts.verbose
    ? tailPane(tmuxName, ac.signal)
    : undefined;

  let interrupted = false;
  const onSigint = () => { interrupted = true; };
  process.on("SIGINT", onSigint);

  try {
    await adapter.preSend(tmuxName, opts.readyWait);

    if (opts.prompt) await txSendPrompt(tmuxName, opts.prompt);

    const completed = await adapter.waitForCompletion(sentinel, opts.timeout, tmuxName);

    if (interrupted) {
      sess.status = "killed";
      session.save(sess);
      info("interrupted");
      return 130;
    }
    if (!completed) {
      sess.status = "timeout";
      session.save(sess);
      die(
        `no completion signal after ${opts.timeout}s\n` +
        "  -- for claude: ensure hook is active (run `claude`, /hooks, acknowledge)\n" +
        "  -- try --ready-wait 8 if TUI is slow to start\n" +
        "  -- use --verbose to watch the tmux pane",
      );
    }

    const { text, transcript } = adapter.extractOutput(payload, tmuxName);

    sess.status = "completed";
    sess.finished = new Date().toISOString();
    sess.transcriptPath = transcript;
    sess.outputFile = session.writeOutput(sid, text);
    session.save(sess);

    if (opts.format === "json") {
      console.log(JSON.stringify({ session: sid, agent: opts.agent, status: "completed", output: text, transcript }, null, 2));
    } else {
      process.stdout.write(text);
      if (text && !text.endsWith("\n")) process.stdout.write("\n");
    }
    return 0;
  } finally {
    process.off("SIGINT", onSigint);
    ac.abort();
    if (tailPromise) await tailPromise;
    txKill(tmuxName);
    try { unlinkSync(sentinel); } catch {}
    try { unlinkSync(payload); } catch {}
  }
}

// -- commands ----------------------------------------------------------------

function cmdRun(agent: string, argv: string[], extra: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      workdir:      { type: "string",  short: "w" },
      verbose:      { type: "boolean", short: "v", default: false },
      "ready-wait": { type: "string",  default: "4" },
      timeout:      { type: "string",  short: "t", default: "600" },
      detach:       { type: "boolean", short: "d", default: false },
      format:       { type: "string",  short: "f", default: "text" },
      stdin:        { type: "boolean", default: false },
    },
    allowPositionals: true,
  });

  let prompt = positionals[0] ?? "";
  if (values.stdin || (!prompt && !process.stdin.isTTY)) {
    prompt = readFileSync("/dev/stdin", "utf-8").trim();
  }
  if (!prompt && !values.detach) {
    die("prompt required for foreground runs (use -d to detach without prompt)");
  }

  const fmt = values.format as string;
  if (fmt !== "text" && fmt !== "json") die(`invalid format: ${fmt}`);

  return runAgent({
    agent,
    prompt,
    workdir: (values.workdir as string) ?? "",
    extraArgs: extra,
    verbose: values.verbose as boolean,
    readyWait: Number(values["ready-wait"]),
    timeout: Number(values.timeout),
    detach: values.detach as boolean,
    format: fmt,
  });
}

function cmdLs(): number {
  const sessions = session.list();
  if (!sessions.length) { info("no sessions"); return 0; }

  for (const s of sessions) {
    if (s.status === "running" && !txExists(s.tmuxSession)) {
      s.status = "dead";
      session.save(s);
    }
  }

  const hdr = `${"SESSION".padEnd(36)} ${"AGENT".padEnd(8)} ${"STATUS".padEnd(10)} ${"CREATED".padEnd(20)} PROMPT`;
  console.log(hdr);
  console.log("-".repeat(hdr.length));
  for (const s of sessions.slice(-30).reverse()) {
    const created = s.created?.slice(0, 19).replace("T", " ") ?? "";
    const p = s.prompt.replace(/\n/g, " ").slice(0, 60);
    console.log(`${s.id.padEnd(36)} ${s.agent.padEnd(8)} ${s.status.padEnd(10)} ${created.padEnd(20)} ${p}`);
  }
  return 0;
}

function cmdAttach(argv: string[]): never {
  if (!argv.length) die("usage: amux attach <session>");
  const s = session.find(argv[0]);
  if (!txExists(s.tmuxSession)) die(`tmux session '${s.tmuxSession}' no longer exists`);
  const proc = Bun.spawnSync(["tmux", "attach-session", "-t", s.tmuxSession], {
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  process.exit(proc.exitCode);
}

function cmdKill(argv: string[]): number {
  if (argv[0] === "--all" || argv[0] === "-a") {
    let n = 0;
    for (const s of session.list()) {
      if (s.status === "running" && txExists(s.tmuxSession)) {
        txKill(s.tmuxSession);
        s.status = "killed";
        s.finished = new Date().toISOString();
        session.save(s);
        n++;
      }
    }
    info(`killed ${n} session(s)`);
    return 0;
  }
  if (!argv.length) die("usage: amux kill <session> | amux kill --all");
  const s = session.find(argv[0]);
  txKill(s.tmuxSession);
  s.status = "killed";
  s.finished = new Date().toISOString();
  session.save(s);
  info(`killed ${s.id}`);
  return 0;
}

function cmdOutput(argv: string[]): number {
  if (!argv.length) die("usage: amux output <session>");
  const s = session.find(argv[0]);
  if (s.outputFile && existsSync(s.outputFile)) {
    process.stdout.write(readFileSync(s.outputFile, "utf-8"));
    return 0;
  }
  if (s.status === "running" && txExists(s.tmuxSession)) {
    process.stdout.write(txCapture(s.tmuxSession));
    return 0;
  }
  die(`no output for ${s.id} (status: ${s.status})`);
}

function cmdHook(argv: string[]): number {
  if (!argv.length) die("usage: amux hook install|check [--agent AGENT]");
  const agentIdx = argv.indexOf("--agent");
  const agent = agentIdx >= 0 ? argv[agentIdx + 1] ?? "claude" : "claude";

  if (argv[0] === "install") {
    if (agent === "claude") installClaudeHook(true);
    else info(`${agent} does not require hook installation`);
  } else if (argv[0] === "check") {
    if (agent === "claude") {
      const ok = claudeHookInstalled();
      info(`claude Stop hook: ${ok ? "installed" : "NOT installed"}`);
      if (!ok) info("  run: amux hook install");
      return ok ? 0 : 1;
    }
    info(`${agent}: no hooks to check`);
  } else {
    die(`unknown hook action: ${argv[0]}`);
  }
  return 0;
}

function cmdClean(): number {
  let n = 0;
  for (const s of session.list()) {
    if (["completed", "failed", "timeout", "killed", "dead"].includes(s.status)) {
      session.remove(s);
      n++;
    }
  }
  info(`cleaned ${n} finished session(s)`);
  return 0;
}

// -- usage -------------------------------------------------------------------

const USAGE = `amux -- Agent MUltipleXer v${VERSION}

usage:
    amux <agent> <prompt> [options] [-- <agent-args>]
    amux <command> [args]

agents:
    claude      Drive Claude Code TUI
    codex       Drive Codex CLI TUI

run options:
    -w, --workdir DIR     Working directory for the agent
    -v, --verbose         Tail the tmux pane to stderr
    -d, --detach          Run in background, return session ID
    -t, --timeout SECS    Max wait for completion (default: 600)
    -f, --format FMT      Output format: text (default) or json
    --ready-wait SECS     TUI startup delay (default: 4.0)
    --stdin               Read prompt from stdin

commands:
    ls                    List sessions
    attach <session>      Attach to a running tmux session
    kill <session|--all>  Kill session(s)
    output <session>      Print session output
    hook install|check    Manage agent hooks
    clean                 Remove finished session records

examples:
    amux claude "fix the auth bug in login.py"
    amux claude "refactor tests" -w ~/project -v
    amux codex "add error handling" -w ~/api
    amux claude "continue fixing" -- --continue
    amux claude "review changes" -d -- --resume abc123
    echo "explain this codebase" | amux claude -w ~/repo
    amux ls
    amux output claude-2026
`;

// -- main --------------------------------------------------------------------

async function main(): Promise<number> {
  if (!Bun.which("tmux")) die("tmux is required but not found in PATH");

  const raw = process.argv.slice(2);
  const dashIdx = raw.indexOf("--");
  const argv = dashIdx >= 0 ? raw.slice(0, dashIdx) : raw;
  const extra = dashIdx >= 0 ? raw.slice(dashIdx + 1) : [];

  if (!argv.length || ["-h", "--help", "help"].includes(argv[0])) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (["-V", "--version"].includes(argv[0])) {
    console.log(`amux ${VERSION}`);
    return 0;
  }

  const [cmd, ...rest] = argv;

  if (cmd in AGENTS) return cmdRun(cmd, rest, extra);
  if (cmd === "run") {
    if (!rest.length) die("usage: amux run <agent> <prompt>");
    return cmdRun(rest[0], rest.slice(1), extra);
  }

  switch (cmd) {
    case "ls":     return cmdLs();
    case "attach": return cmdAttach(rest);
    case "kill":   return cmdKill(rest);
    case "output": return cmdOutput(rest);
    case "hook":   return cmdHook(rest);
    case "clean":  return cmdClean();
    default:       die(`unknown command: ${cmd}\n\nrun 'amux --help' for usage`);
  }
}

process.exit(await main());
