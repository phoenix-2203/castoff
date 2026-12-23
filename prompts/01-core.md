Read SPEC.md first. It is the contract. Build only what this prompt asks for.

Set up the project:
- Node 22.18+, TypeScript, ES modules, `node --test`. Few dependencies: @future-agi/omega-core, plus dev tools.
- AGENTS.md with these working rules: one small logical change per commit; push to origin right after every commit; run typecheck and tests before each commit; plain commit messages that say what changed; never rewrite history; never commit secrets.
- A GitHub Actions workflow that runs typecheck and tests.
- Follow those rules from the first commit. The first commit is SPEC.md.

Then build these parts, each with tests, in this order:
1. Verdict: a pure function that takes the issue facts and the probe exit codes and returns one verdict from the SPEC table.
2. Versions: given npm publish dates and the fix date, pick the old and current versions. Ignore pre-releases.
3. Judge: install one package version in a fresh folder, run a probe under the SPEC safety limits, three times per version.
4. Night log: append-only JSON lines, with heartbeat.

Tests must not need the network, except one live test that runs only with CASTOFF_LIVE=1. It writes a hand-made probe for the "Known real case" in SPEC.md and must give `healed`.

Finish by running the tests and the live test, and show me their real output. If something in SPEC.md cannot work, stop and tell me instead of working around it.
