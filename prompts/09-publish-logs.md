Read SPEC.md and AGENTS.md first. Pull main often: the crew's pull requests land on it while you work. A recheck and a `castoff try` are running in this folder: do not touch their runs, .castoff/ or their locks, and do not touch ~/nightshift/castoff-check. Never use `git add .` or `-A`: add files by name.

Part 1. Tests that depend on timing. "--stop-at cuts off the note that is in progress" failed once today on GitHub, and would keep one of the crew's pull requests from being merged. Find its cause and fix that, not the symptom: no longer waits, no retries, no skip. Look for other tests with the same cause and fix those too. Prove it by running the test files you changed 20 times while the machine is busy.

Part 2. Someone who is not us clones the repo and runs `node src/cli.ts run --rehearsal --notes notes/rehearsal.json`, with gh signed in but without the right to push here. Judges will do exactly this, kill it, and start it again. Say in SPEC.md what happens at the Gatekeeper, and test it offline: the run must go on, the note keeps its verdict and patch, the report says that the pull request could not be opened and why, nothing waits for long, and a kill -9 before and after that point resumes without doing finished steps again. Fix what does not work.

Part 3. Publish what is finished, so that people can check it. Each point its own commit.
- `notes/rehearsal.json`, `notes/queue.json`, `notes/queue-before-reorder.json` and `notes/recheck.json`.
- The prompts: copy `~/nightshift/prompts/*.md` to `prompts/`, unchanged.
- From these finished runs only: `2026-12-22T21-49-43.468Z`, `2026-12-22T23-10-08.244Z`, `2026-12-22T23-47-09.744Z`, `rehearsal-2026-12-22T23-37-02.282Z` and `2026-12-23T00-46-03.481Z`: `night.jsonl`, `morning.md`, `review.jsonl` when it is there, and every `removal.patch`. Byte for byte as they are now: check with sha256 before and after. The night.jsonl of the last one must be e499c8177882cd92c6fd0cf3b2b201676c74b38dcb49ccbf490568e44b7860d9.
- Not the `probe.mjs` files in runs/. The ones of healed notes are in `probes/` already, and copies would be repeated code. Put the others of each run in one `probes.tar.gz` beside its log, and add a .gitignore rule for `runs/*/probes/*/probe.mjs` so that nobody adds them by accident.
- Before each commit, search what you add for home folder paths, e-mail addresses, tokens and keys. If you find any, stop and tell me instead of changing a log.

The gate on main must stay green with 0 open issues, without excluding, marking or skipping anything. Finish when that is so and all tests pass. Tell me the commit, the number of tests, what caused the timing problem, and what someone without push rights sees.
