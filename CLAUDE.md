# amux -- Agent MUltipleXer

Single-file Python CLI. Zero external dependencies. Requires tmux + target agent CLI.

## Architecture

amux drives AI agent TUIs (Claude, Codex) through detached tmux sessions:
1. Creates a tmux session running the agent
2. Pastes the prompt into the TUI and submits
3. Waits for completion via agent-specific detection (hooks for Claude, process-exit/idle for Codex)
4. Extracts the response from transcript or pane capture
5. Kills the tmux session and returns output

## Key design choices

- Claude completion: Stop hook writes sentinel file + JSON payload. Hook gated on $AMUX_SENTINEL env var so normal sessions are unaffected.
- Codex completion: Process exit touches sentinel; fallback to pane-idle detection (AMUX_CODEX_IDLE env, default 20s).
- Session state persisted to ~/.amux/sessions/ as JSON. Prefix-match for easy reference.
- Prompts injected via tmux set-buffer + paste-buffer (multiline-safe, no shell escaping issues).

## Files

- `amux` -- the entire tool, single executable Python file
- `ref/claude-i` -- original reference implementation by isingh

## Testing

```sh
./amux --help
./amux hook check
./amux claude "echo hello" --timeout 30 -v
./amux ls
```
