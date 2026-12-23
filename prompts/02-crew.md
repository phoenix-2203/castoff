Read SPEC.md and AGENTS.md again. Same commit rules: one small change per commit, each pushed at once.

First, three small fixes to what you built, each with a test:
- A probe that ends without calling `process.exit` now exits 0, which reads as "bug absent". Make the guard's default exit code 2, so only an explicit 0 counts.
- Many bugs need more than one package, such as react with react-dom. Let a probe request name extra packages at exact versions. Extras follow the same name and version checks, and stay the same for the old and current runs.
- Picking the old version by date alone can pick a late patch of an older major line. Prefer the highest stable version published before the fix.
Update SPEC.md where these change it, and add this limit to it: a probe can still reach the network, but it gets no tokens and can read only its own folder.

If the current version cannot be read exactly from the project's files, the verdict is `cannot_test`, with the reason.

Then build the crew as one Omega workflow per note, using @future-agi/omega-core. Read its type definitions in node_modules before using an API. Do not guess names.

1. Historian: issue facts through `gh api`, versions through npm.
2. Reader: an Omega agent whose model is a custom Omega ModelProvider that calls headless Tirion in ask mode. It returns JSON that is checked before use.
3. Prover: Omega's subagent runner starts headless Tirion to write `probes/<note id>/probe.mjs`. The prompt must require the exit codes from SPEC.md and enough waiting time for delayed behaviour.
4. Judge step, then a conditional edge: only `healed` goes on to the Remover.
5. Remover: Tirion edits a copy of the affected file; save the change as `probes/<note id>/removal.patch`.
6. Saved progress and the lock, as SPEC.md says.
7. Commands: `castoff run --notes <file>` and `castoff status`.

Headless Tirion must always run with `--prompt-permission-mode fail-on-ask`, a `--timeout`, and `--format result-json`. Pass HOME, PATH and USER, because the Claude plan sign-in needs them, and no tokens.

Tests: use fake Tirion and fake gh programs. One test must start a run, `kill -9` it in the middle of a note, start it again, and prove from a side-effect log that no finished step ran twice.

Then run it for real on the "Known real case" only and show me the output.
