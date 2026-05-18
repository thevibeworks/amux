# Contributing to amux

## Setup

```bash
git clone https://github.com/thevibeworks/amux.git
cd amux
bun install
```

Requires [bun](https://bun.sh) >= 1.0 and [tmux](https://github.com/tmux/tmux) >= 3.0.

## Development

amux is a small TypeScript project. Four source files, zero runtime npm dependencies.

```bash
bun test              # run all 74 tests (~400ms)
bun x tsc --noEmit    # type check
bun amux.ts --help    # run locally
```

## Guidelines

- **Bun + tmux only.** No node-only APIs. No runtime npm dependencies. If bun provides it natively, use that.
- **Test what you change.** Every PR that touches `lib/` or `amux.ts` should include or update tests. Tests run without tmux -- they isolate via temp directories and env vars.
- **Match the code style.** No comments explaining what the code does. Brief "why" comments only when the reason is non-obvious. Let types and names do the talking.
- **One agent adapter per agent.** Adding a new agent means a new class in `lib/agents.ts` implementing `AgentAdapter`, plus a registry entry in `AGENTS`.

## Test Structure

| File | Scope |
|---|---|
| `tests/agents.test.ts` | Adapter command building, output extraction, hook lifecycle |
| `tests/session.test.ts` | Session CRUD, prefix find, cleanup |
| `tests/cli.test.ts` | CLI integration via `Bun.spawn` subprocess |

Tests use `AMUX_HOME` and `AMUX_CLAUDE_SETTINGS` env overrides to isolate from real state.

## Pull Requests

- Keep PRs focused. One logical change per PR.
- CI must pass (tests + type check).
- Describe what changed and why in the PR body.

## Bug Reports

Include:

- OS and architecture
- bun version (`bun --version`)
- tmux version (`tmux -V`)
- Agent and version (e.g., `claude --version`)
- The exact command you ran
- Verbose output if applicable (`-v` flag)
