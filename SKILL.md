---
name: amux
description: >
  Drive AI agent TUIs (Claude Code, Codex) through tmux sessions to stay
  within interactive subscription limits. Use when: delegating work to
  another agent, running Claude/Codex programmatically without extra-usage
  billing, managing background agent sessions, avoiding claude -p charges.
  Triggers: amux, agent multiplexer, delegate to agent, run claude in
  background, drive TUI, avoid extra usage, background codex, tmux agent.
---

# amux -- Agent MUltipleXer

## Overview

amux wraps agent CLIs (Claude Code, Codex) in real tmux terminal sessions,
driving the interactive TUI programmatically. This keeps usage within normal
subscription limits -- `claude -p` (programmatic mode) bills as extra usage
after June 15 2026; amux avoids that by driving the interactive mode instead.

## Setup

Run via bun (requires bun + tmux in PATH):
```bash
bun /Users/eric/wrk/src/github.com/claude-code/WIP/260517_iclaude/worktree/amux/amux.ts --help
```

Or link globally: `cd <amux-dir> && bun link`, then use `amux` directly.

Before first use with Claude, install the completion hook:
```bash
amux hook install
```
This adds a Stop hook to `~/.claude/settings.json` gated on `$AMUX_SENTINEL`
-- it has zero effect on normal Claude sessions.

If the first run hangs: open `claude` interactively, run `/hooks`, acknowledge
the hook, exit, then retry.

## Quick Start

```bash
# Run a prompt against Claude Code in the current directory
amux claude "fix the auth bug in login.py"

# Run in a specific project directory
amux claude "refactor the test suite" -w ~/project

# Background task -- returns immediately
amux claude "audit security of auth module" -d -w ~/project
amux ls                          # check status
amux output claude-2026...       # get result (prefix match works)

# JSON output for programmatic consumption
amux claude "list all TODO comments" -f json -w ~/repo

# Pipe prompt from stdin
echo "explain this codebase" | amux claude -w ~/repo

# Pass flags through to the agent CLI
amux claude "continue the refactor" -- --continue
amux claude "review changes" -- --resume abc123
amux codex "add error handling" -w ~/api -- --full-auto
```

## Commands

| Command | Description |
|---|---|
| `amux claude "prompt"` | Run prompt through Claude Code TUI |
| `amux codex "prompt"` | Run prompt through Codex CLI TUI |
| `amux ls` | List all sessions with status |
| `amux attach <session>` | Attach to a running tmux session |
| `amux output <session>` | Print session output (prefix match) |
| `amux kill <session>` | Kill a session |
| `amux kill --all` | Kill all running sessions |
| `amux hook install` | Install Claude Stop hook |
| `amux hook check` | Check if hook is installed |
| `amux clean` | Remove finished session records |

## Run Options

| Flag | Description |
|---|---|
| `-w, --workdir DIR` | Working directory for the agent |
| `-v, --verbose` | Tail tmux pane to stderr (debug) |
| `-d, --detach` | Run in background, return session ID |
| `-t, --timeout SECS` | Max wait for completion (default: 600) |
| `-f, --format text\|json` | Output format |
| `--ready-wait SECS` | TUI startup delay (default: 4.0) |
| `--stdin` | Read prompt from stdin |
| `-- <args>` | Pass-through args to agent CLI |

## How It Works

1. Creates a detached tmux session running the agent CLI
2. Waits for the TUI to start (`--ready-wait`, default 4s)
3. Pastes the prompt via `tmux set-buffer` + `paste-buffer` (multiline-safe)
4. Waits for completion:
   - **Claude**: Stop hook writes a sentinel file + JSON payload
   - **Codex**: Process exit touches sentinel; fallback idle detection (20s)
5. Extracts output from Claude's transcript JSON or Codex's pane capture
6. Kills the tmux session, returns output

## Troubleshooting

- **First run hangs**: Run `claude` interactively, `/hooks`, acknowledge, exit, retry.
- **Timeout**: Increase `--ready-wait` if TUI is slow to start. Use `-v` to watch.
- **Hook not firing**: Run `amux hook check`. Reinstall with `amux hook install`.
- **Codex idle detection**: Set `AMUX_CODEX_IDLE=30` env var to adjust threshold.

## Session Data

Sessions persist in `~/.amux/sessions/` as JSON. Session IDs support prefix
matching -- `amux output claude-2026` matches `claude-20260517-143000-12345`.
