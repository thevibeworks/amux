# amux -- Agent MUltipleXer

Bun + TypeScript CLI. Zero npm deps. Requires tmux + target agent CLI (claude/codex).

## Architecture

amux drives AI agent TUIs through detached tmux sessions:
1. Creates a tmux session running the agent
2. Pastes the prompt into the TUI via tmux buffer (multiline-safe)
3. Waits for completion via agent-specific detection
4. Extracts the response and kills the session

Completion detection:
- Claude: Stop hook writes sentinel file + JSON payload. Hook gated on $AMUX_SENTINEL.
- Codex: Process exit touches sentinel; fallback to pane-idle detection (AMUX_CODEX_IDLE env).

## Files

```
amux.ts           Entry point -- CLI dispatch + run orchestration
lib/tmux.ts       tmux wrapper functions (spawn, capture, send)
lib/session.ts    Session type + filesystem CRUD (~/.amux/sessions/)
lib/agents.ts     Agent adapters (Claude, Codex) + hook management
ref/claude-i      Reference implementation (isingh gist)
```

## Running

```sh
bun amux.ts --help
bun amux.ts hook check
bun amux.ts claude "hello" -v -t 30
bun amux.ts ls
```

Or link globally: `bun link` then `amux claude "prompt"`
