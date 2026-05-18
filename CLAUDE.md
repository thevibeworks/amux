# amux -- Agent MUltipleXer

Bun + TypeScript CLI. Zero runtime npm deps. Requires tmux + target agent CLI.

## Architecture

amux drives AI agent TUIs through detached tmux sessions:

1. `txNewSession` -- launch agent CLI in a detached tmux session
2. `adapter.preSend` -- agent-specific init (Claude: sleep; Codex: dismiss trust dialog, wait for MCP)
3. `txSendPrompt` -- paste prompt via tmux buffer + Enter (multiline-safe, 800ms settle)
4. `adapter.waitForCompletion` -- poll for sentinel file (Claude: Stop hook; Codex: process exit + idle)
5. `adapter.extractOutput` -- parse transcript JSONL (Claude) or capture pane (Codex)
6. `txKill` -- tear down tmux session, clean up temp files

Sentinel env var (`AMUX_SENTINEL`) is exported into the tmux shell so hooks and wrappers can write to it. Gated -- no effect on normal agent sessions.

## Files

```
amux.ts              CLI dispatch + runAgent orchestration
lib/tmux.ts          tmux spawn wrappers (tx, txCheck, txSendPrompt, txSendKeys)
lib/agents.ts        AgentAdapter interface + Claude/Codex implementations + hooks
lib/session.ts       Session type, filesystem CRUD, prefix-match find
tests/               74 tests, isolated via AMUX_HOME + AMUX_CLAUDE_SETTINGS env
ref/claude-i         Vendored reference implementation
```

## Dev commands

```sh
bun test              # 74 tests, ~400ms
bun x tsc --noEmit    # type check
bun amux.ts --help    # run locally
bun link              # install globally as `amux`
```

## Adding an agent

1. Add a class implementing `AgentAdapter` in `lib/agents.ts`
2. Register it in the `AGENTS` record
3. Implement `buildLaunchCmd`, `preSend`, `waitForCompletion`, `extractOutput`
4. Add tests in `tests/agents.test.ts`
