# CaseBranch

Use `npm test` and `npm run demo`. The demo uses a scripted backend and writes only to temporary directories. Use `npm run demo -- --live-codex` to exercise the live adapter with a configured Codex CLI.

`src/decisions.js` validates proposals and derives contracts. `src/verify.js` runs the `solve(input)` seam in isolated Node processes. `src/agent.js` contains the proposal backend and the detached build workflow. `bin/casebranch.js` is the CLI. Keep the user's explicit choices as the source of expected outputs and run verification outside the agent's writable worktree snapshot.
