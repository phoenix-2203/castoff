Read SPEC.md and AGENTS.md first. Two rechecks are running, one in this folder and one in ~/nightshift/castoff-check. Do not touch their runs, .castoff/ or their locks. Pull main often, because their pull requests land on it. Never use `git add .` or `-A`.

Build one thing: the morning report as a web page, so that a person with a coffee sees in 20 seconds what the crew found, and can check any answer with one click.

**The command.** `castoff page <run> [<later run> ...]` reads only `night.jsonl`, `review.jsonl` and `tries.jsonl` in `runs/<name>/` and writes `docs/index.html`. No network, no `.castoff/`, no model. The first run is the night. For a note that is in more than one run, the last run named has the say. The same input gives the same bytes. It also prints the numbers on the page as plain text. An unfinished or unknown run is an error that says so. Use the code that is there already for reading stories, reviews and tries; the rule for "ready" must not exist twice.

**What the page says, from top to bottom:**
1. "Good morning." with when the night started and stopped in the run's local time (Africa/Lagos), how long that was, how many notes and projects, and that nobody touched it. Take all of it from the log.
2. The night as a strip: one thin bar per note, in order of time, coloured by its answer that night, with the hours below it. A legend with words, so that colour is never the only sign.
3. The numbers now: can come off, can come off after an update, still broken, not proven (not_reproduced, could_not_tell, flaky and error together), cannot be tested, not a workaround. Beside each, how many it was after the night. Say in one line that later rechecks changed some answers, and name those runs.
4. "Look at these first": healed notes whose patch the review calls ready and whose try did not fail. For each: project, file, package, version with the bug and version without it, which checks of the project ran and passed, or that they could not be tried and why, and links to the bug, the file at that commit, the probe, the patch and the pull request here.
5. "Bug gone, but don't use this patch yet": the other healed notes, each with the reason in one line: the Reviewer's reason, the check that failed, or no patch.
6. "Update first": package, the version in use, the version without the bug.
7. "What went wrong", as plainly as the good news: errors, pull requests that SonarQube refused and why, notes that could not be proven, all counted from the log. Link to `AUDIT.md` and say that it lists the mistakes found by checking the answers by hand.
8. Everything else in a table that can be searched and filtered by answer. The page must be complete without JavaScript; the filter only hides rows.
9. A last line: nothing was sent to these projects, and a person decides. Link to the repo and the log.

**Links** go to GitHub at `phoenix-2203/castoff`, branch `main`, and to files that are published there or will be with the run: the log, `runs/<run>/probes/<note>/removal.patch`, `probes/<note>/probe.mjs` for merged healed notes. For a probe that is only in `probes.tar.gz`, link that file. Never link something that does not exist: check the paths in the repo folder, and leave a link out if its file is missing.

**Look.** One file, no outside fonts, scripts or images. Warm morning paper: background #ffd9a8 at the top fading to a very light tone where people read, text #23180f, green #176b43, red #b3261e, dark blue #16213a. The strip sits on dark blue, like the night. Big calm numbers, short lines, lots of space. It must look good at 1280 wide and at 390 wide, without scrolling sideways. Real headings, real tables, keyboard focus that can be seen, contrast of at least 4.5 to 1. Plain words, a little warmth, no jokes about the projects, no exclamation marks.

**Safety.** Everything from the logs was written by strangers or a model: escape all of it, allow only https links, and set a Content-Security-Policy in a meta tag that allows nothing from outside and the inline script only by its hash.

**Tests, offline:** the last run has the say; the counts add up to the number of notes; "ready" agrees with `castoff report`; a note with `<script>` and quotes in its text and a `javascript:` link comes out harmless; a missing file gives no link; the same input gives the same bytes.

Put the command in SPEC.md. One small commit per change, pushed one by one. The gate on main must stay green with 0 open issues, without excluding, marking or skipping anything, and the page counts too. Do not commit `docs/index.html` yet: the last runs are still going. Make it now from `2026-12-23T00-46-03.481Z 2026-12-23T10-14-57.221Z` to look at, and tell me the path, the numbers it printed, the commit and the number of tests. Aim to finish in 45 minutes: if time gets short, leave out the search and filter first, nothing else.
