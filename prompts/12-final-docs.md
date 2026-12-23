Read SPEC.md and AGENTS.md first. This is the last job before the deadline: documents and logs only, no change to src/ or test/. Pull main first. Never use `git add .` or `-A`: add files by name. Push after every point. If something does not fit what you find, stop and tell me; do not guess. No crew is running any more. Do not touch .castoff/.

1. Copy `~/nightshift/evidence/README-final.md` to `README.md` and `~/nightshift/evidence/AUDIT-final.md` to `AUDIT.md`, unchanged. Then check every claim in both against the code, SPEC.md and the logs: commands, file names, roles, numbers, links inside the repo. Do not edit the text yourself. Give me a list of anything that is wrong, with the right fact.

2. Publish the finished runs that are not on GitHub yet, in the same way as the five before: `night.jsonl`, `morning.md`, `review.jsonl` and `tries.jsonl` when they are there, every `removal.patch`, and the loose probes as one `probes.tar.gz`. Byte for byte: check sha256 before and after.
   - From `~/nightshift/castoff-check/runs/`: copy `2026-12-23T07-59-58.390Z` and every later run that has ended into `runs/` here. Only read in that folder.
   - From `runs/` here: `2026-12-23T10-14-57.221Z` and every later run that has ended.
   - `runs/2026-12-23T00-46-03.481Z/tries.jsonl`.
   Do not change the `night.jsonl` or `morning.md` of the night. Its `morning.md` must stay 32b25d34f60d2f08102ebc441f98eeb4908e78d6352e36d3d5324affddab7383, the report as the crew left it. Write the report again with the reviews and tries in it, save that one as `runs/2026-12-23T00-46-03.481Z/morning-reviewed.md`, and put the first one back.
   For the other runs, write the report again so that it has the reviews and tries, before you publish it.

3. Copy to `notes/`: `~/nightshift/evidence/blind-check.md`, `~/nightshift/castoff-check/notes/second-pass.json`, and `notes/recheck-newest.json`, which is here already. Copy `~/nightshift/prompts/10-newest-first.md` and `11-report-page.md` and `12-final-docs.md` to `prompts/`, unchanged.

4. Last, make the page from what is published now:
   `node src/cli.ts page 2026-12-23T00-46-03.481Z 2026-12-23T07-59-58.390Z 2026-12-23T10-14-57.221Z 2026-12-23T13-00-22.675Z 2026-12-23T13-00-44.656Z`
   It must print 48 can come off, 27 after an update, 68 still broken, 27 not proven, 15 cannot be tested, 10 not a workaround, 22 to look at first. If it does not, stop and tell me. Commit `docs/index.html` and check that every link on it that goes to our own repo opens on GitHub.

Before each commit, search what you add for e-mail addresses, tokens, keys and personal names. Home folder paths and the macOS temp folder are accepted. If you find anything else, stop and tell me.

Finish when all tests pass, the gate on main is green with 0 open issues, and `git status` shows nothing that should be published. Tell me the commit, the list from point 1, and which runs you published.
