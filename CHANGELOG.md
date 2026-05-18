# Changelog

## 0.1.0 -- 2026-05-18

Initial release.

### Features

- **Multi-agent support**: Claude Code and Codex via adapter pattern
- **Session management**: `ls`, `attach`, `kill`, `output`, `clean` with prefix matching
- **Claude completion**: Stop hook with sentinel file + JSON payload transcript parsing
- **Codex completion**: Process-exit sentinel + pane-idle fallback detection
- **Codex preSend**: Auto-dismisses trust dialog, waits for MCP server init
- **Workdir support**: `-w` flag sets the agent's working directory
- **Detach mode**: `-d` flag runs sessions in background
- **JSON output**: `-f json` for programmatic consumption
- **Stdin piping**: `echo "prompt" | amux claude`
- **Pass-through args**: `amux claude "prompt" -- --continue --model opus`
- **Hook management**: `amux hook install` / `amux hook check`
- **Signal handling**: Clean Ctrl-C teardown of tmux sessions

### Architecture

- Bun + TypeScript, zero runtime npm dependencies
- 4 source files: `amux.ts`, `lib/tmux.ts`, `lib/agents.ts`, `lib/session.ts`
- 74 tests across 3 test files, ~400ms
- Full type checking via `tsc --noEmit`

### Credits

Based on [claude-i](https://gist.github.com/isingh/62bdfd0886b0b72bf6231c44f0389ecc) by [@isingh](https://github.com/isingh).
