# CaseBranch

CaseBranch is a coding-agent harness for requirements with more than one plausible interpretation. It shows competing behaviors on the **same input**, records the developer's choice, and checks that the resulting implementation follows that choice.

For a 25% discount on 1,001 cents, “round to the nearest cent” gives **751** and “round down” gives **750**. Pick one and CaseBranch creates a runnable contract. The demo runs both interpretations so you can see the rejected one fail.

## Try the demo

Requires Node.js 22+ and Git. No API key or package installation is required.

~~~sh
npm run demo
npm run demo -- --nearest
npm test
~~~

## Use it on your own task

Run commands as `node bin/casebranch.js` from this checkout or install from the checkout with `npm install -g .`.

~~~sh
casebranch preview --proposal examples/discount.json
casebranch choose --proposal examples/discount.json --pick fractional-cent=floor --out pricing-contract.json
casebranch verify --contract pricing-contract.json --repo ./shop --module pricing.mjs
~~~

With a signed-in Codex CLI, generate a proposal and ask it to build a verified patch.

~~~sh
casebranch propose --repo ./shop --request "Return the final price in whole cents after applying a percentage discount." --out proposal.json
casebranch preview --proposal proposal.json
casebranch choose --proposal proposal.json --pick DECISION=OPTION --out pricing-contract.json
casebranch build --contract pricing-contract.json --repo ./shop --module pricing.mjs --patch pricing.patch
~~~

Replace the example choice with the actual IDs printed by `preview`. Pass one `--pick` for each decision. Choose from a proposal you reviewed or edit the proposal yourself before locking it in.

## Format and behavior

- A proposal has `version`, `request`, and `decisions`. Each decision has an `id`, `question`, `options`, and `examples`. Every example maps one JSON input to the expected output under each option. See [the discount proposal](examples/discount.json).
- Every pair of options must differ on at least one shared example. Selected options that demand different outputs for the same input are rejected. The saved contract records the chosen labels and SHA-256 of the proposal.
- Verification imports a JS module with a named `solve(input)` export. It calls the function in a fresh Node process for each example and compares the JSON result with the selected output. An input adapter can wrap an existing API.
- `build` gives Codex the selected examples and the current UTF-8 module (up to 40 KB), applies its single-module draft to a temporary detached checkout, and checks the resulting commit in a fresh worktree before exporting a patch. It leaves the caller's branch and working files intact. Apply the patch through your normal review workflow.
- Exit codes are `0` for success, `1` for invalid input or an operational error, and `2` for an unverified build or any mismatch. Use `--json` for structured proposal and choice output. Verification and build always emit JSON.

This is a local prototype for trusted JavaScript projects. Worktrees and child processes do not isolate untrusted code. Checks cover the selected examples, so keep your project's usual tests.

## License

[MIT](LICENSE).
