Read SPEC.md and AGENTS.md again. Same commit rules: one small change per commit, each pushed at once.

Do part 0 before anything else.

0. Check the gate works. Open a tiny real pull request in our own repo and see whether SonarQube Cloud analyses it and reports a result on that commit. Project key: `phoenix-2203_castoff`. The project is public, so read results from the sonarcloud.io API without a token. If pull requests are not analysed, stop and tell me before building part 1.
   Check that `main` itself passes the quality gate with no open issues. If not, fix them properly first.

   Then correct my earlier wording about the current version. Most projects ask for a range such as `^1.2.3`, and those must not all become `cannot_test`. Use the exact version from the project's lockfile when it can be read. If there is no readable lockfile, use the highest stable version the range allows, and record that it came from the range. Only when neither works is it `cannot_test`. The report must say which source was used.

1. Gatekeeper: put the probe and patch on a branch in our own repo, open a pull request, wait for the SonarQube Cloud result on that exact commit, and merge only if it passed. A missing or old result is never a pass. On failure, read the issues from SonarQube, send them to Tirion once, and try again. Every action first checks whether it was already done.

2. Scout: build the queue with `gh search code`, respecting its rate limit. JavaScript and TypeScript only. Skip forks, vendored files and duplicates. Prefer notes whose issue is closed and whose package is on npm. The known case took 90 seconds, so 7 working hours needs a long queue: aim for at least 300 real notes before the run, with the "Known real case" first, and keep finding new ones during it. Put notes most likely to be testable first. If you cannot find 300, tell me the real number. Do not lower the bar to reach it.
   A new run starts with its own saved state, so notes finished in a rehearsal are done again. Only a killed run continues from old state. Notes that ended in `error` can be retried with `--retry-errors`.

3. The strict clock. The rules ask for 6 hours unattended and do not say whether waiting or a restart counts, so assume neither does.
   - The run stops taking new notes only after 7 hours of working time in one process. Add `--work-hours`, default 7, and `--stop-at <local time>` as a hard limit.
   - Working time means a note, a search or a check is actually in progress. Waiting for a usage limit, a rate limit or the network is waiting time. A gap of more than 10 minutes between heartbeats means the Mac slept: log it as a gap and count none of it.
   - A restart or a gap starts the clock again. Waiting pauses it.
   - While the model is limited, keep doing useful work that needs no model: searching, reading issue states, choosing versions, running probes already written, watching pull requests. Never invent busywork to fill time.
   - Start macOS `caffeinate -ims -w <our pid>` with the run.
   - Commands read stdin from nowhere, so nobody can answer them.
   - `castoff clock <run>` works all this out from the log alone. It prints start, end, longest unbroken stretch, working time, waiting time, gaps and restarts, and says PASS only if one stretch without a restart or gap holds at least 6 hours of working time.

4. Waiting on usage limits, rate limits and lost network, as SPEC.md says, without failing the note.

5. Morning report: `runs/<start>/morning.md`. First line: how many notes were checked and how many workarounds can come off. Then: what is proven, what needs you, what went wrong, what was not tested. Include the clock's numbers. Every number comes from the night log.

6. `castoff report <run>` rebuilds the report from the log alone.

Add the strict clock to SPEC.md. Test it with made-up logs: a clean night, a long wait, a restart at hour 5, a sleeping Mac, and a night just under 6 hours.

Then do a 15-minute rehearsal with 3 notes, kept in its own run folder and labelled as a rehearsal. Partway through I will kill it and start it again.
