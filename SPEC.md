# Castoff: spec

Planned with Claude. All product code is written by Tirion.

## In one sentence

Code says "remove this once bug #123 is fixed". The bug got fixed and nobody came back. Castoff works through those notes overnight and proves which workarounds can come off.

## The one rule

A workaround may be removed only when a probe **fails on a version older than the one the project uses now, and passes on the one it uses now**, three times each. Older is by version number, never by date. A newer version that shows the bug never counts, and neither does an older one whose runs disagree. Code decides this, never a model. Anything else stays and is listed for a person.

A closed issue is only a hint. It proves nothing.

## Words

- **Note:** a comment that ties a piece of code to a GitHub issue or pull request.
- **Probe:** a tiny standalone Node script that shows the bug. Exit 0 = bug absent. Exit 1 = bug present. Exit 2 = could not tell. A probe that crashes, or ends without naming an exit code, counts as exit 2. It may need extra packages, each at an exact version that stays the same for every version that is tested. **Helper:** an extra package that the project does not name, such as jsdom for a bug in a component. It gets the highest stable version that says it runs on our own Node, and the log and the report call it "a helper, not from the project". The package under test is never a helper.
- **Old version:** a version with a lower number than the current one. The first one that is tried is the highest stable version published before the issue was closed, which can turn out to be newer than the current one. **Current version:** the one the project uses. An exact version in its `package.json` counts. For a range such as `^1.2.3` it is the exact version in the project's lockfile. Without a readable lockfile it is the highest stable version the range allows, and the log and the report say that it came from the range. A package that no `package.json` names counts when the lockfile holds exactly one version of it, and the log and the report say so.

## Verdicts

| Verdict | When |
|---|---|
| `healed` | An older version exits 1 and the current version exits 0, three times each |
| `update_first` | The current version exits 1 and a newer stable one exits 0, three times each. No patch and no pull request |
| `still_broken` | The current version exits 1 three times, and no newer version we tested is without the bug |
| `not_reproduced` | The current version exits 0, and no older version showed the bug: at least one exits 0, or there is none |
| `could_not_tell` | No pair of versions gave a clear answer, and one exits 2 three times: our probe did not work |
| `flaky` | No pair of versions gave a clear answer, because the three runs disagree |
| `not_a_workaround` | The note only mentions the link, or the link is the change that added the workaround |
| `not_fixed_upstream` | Still open, closed as not planned, or closed without merging |
| `cannot_test` | Needs a browser, another OS, a non-npm dependency, or too much disk, or neither the lockfile nor the range gives the current version of the package under test, or of an extra package that the project does name. Also when no version of a helper runs on our Node |
| `error` | Something broke. Say what |

Unknown is never counted as healed.

## More versions

An issue is often closed long after its fix came out, so the version of that day can have the fix already, or be of a newer major than the one the project uses. When the first two versions do not give `healed`, the Judge runs the same probe, unchanged, on more versions of the package under test. The extra packages stay the same.

- **Below the current version, until one shows the bug:** the highest stable release below it on the day the issue was opened, then the first stable release of the major the project uses, then the last stable release of the major before it.
- **Above the current version, only when the current one shows the bug:** the highest stable release of the same major, then of each later major, from low to high, until one does not show it. The report names the lowest one we tested without the bug, as "the first one we tested without the bug". It never says that the fix came with that one.
- **More above than the limit allows:** then the newest one on that list runs first, so that a project many majors behind still gets to it. When it gives no clear answer (exit 2 three times, runs that disagree, or a failed install), the next lower one runs, until one shows the bug or does not show it. After that, what is left of the limit goes to the others, from low to high as above. So the version that the report names is still the lowest one we tested without the bug, but there can be untested ones below it. When all of them fit in the limit, or the first two versions already gave a newer one without the bug, the order is only from low to high.
- When the limit left versions out, a `still_broken` says how many newer ones on that list were not tested, in its reason and in the report.
- With a current version that shows the bug, the ones above it run before the ones below it, because only they can still change the verdict.
- A version that was run already is skipped. At most 6 more for one note. Three runs each.
- An install that fails is logged, and the next version is tried. Only when the current version cannot be installed is there no answer, and the note is an `error`.
- Versions are chosen first. A repair is considered only after all of them.

## Second try

When the verdict would be `could_not_tell`, so no pair of versions gave a clear answer, the Prover gets one chance to repair the probe, and the Judge runs it again on every version from the start.

- The Prover sees the probe and what it printed on the current version and one other, as data inside markers. They are called run A and run B, in random order and without version numbers. It is not told which version is old or new, nor which answer we hope for.
- It fixes the setup and keeps testing the same behaviour. If the bug cannot be tested this way, it says so and changes nothing. Then the verdict stays `could_not_tell`, and nothing runs again.
- One repair at most. A probe that gave any other answer is never repaired this way, also not a flaky one.
- Exit 1 on an older version and 0 on the current one stays the only way to `healed`.
- The log records the first and the second exit codes and what the repair did. The report counts repaired probes separately.

## The crew (Omega)

One Omega workflow per note. Outer queue, one note at a time.

| Role | Kind | Job |
|---|---|---|
| Scout | code | Finds notes with `gh search code`, reads files with `gh api`. Does not clone repos |
| Reader | agent | Says whether the note is a real workaround, and names the npm package and the bug |
| Historian | code | Issue state, open and close date, and which versions to try, from npm publish dates |
| Prover | agent, through Tirion | Writes the probe, and repairs it once when it could not tell |
| Judge | code | Runs the probe on the first two versions and on more when needed, gives the verdict |
| Remover | agent, through Tirion | For `healed` only: edits the affected file so the workaround is gone, saved as a patch |
| Gatekeeper | code | Opens a pull request in **this** repo with the probe and patch. Merges only after the SonarQube Cloud check and every GitHub check pass on that exact commit. A missing or old result is never a pass |
| Reviewer | agent | After the run, with `castoff review`: answers four questions about each patch. Code gives the result |
| Tester | code | After the run, with `castoff try`: tries each patch in its project, on a machine that GitHub throws away |
| Reporter | code | Writes the morning report. Beside every patch it says what was run in its project, or that the project's own tests were not run, and beside every version where it was read from |

- The Reader and the Reviewer are Omega agents. Their model is a small custom Omega `ModelProvider` that calls headless Tirion in ask mode.
- Every file change is made by headless Tirion (`tirion --prompt`), started by Omega's subagent runner.
- If SonarQube fails a probe, its issues go back to Tirion for one repair. If it fails again, the pull request stays open and is reported.

## Saved progress

- State lives in `.castoff/` (git-ignored), using Omega's own workflow run store and checkpoints.
- After `kill -9` at any moment, running the same command again continues from the last saved step.
- Finished steps are never repeated. The Judge also saves each version it has finished, in a file of its own next to the state of the note, so a kill or a wait between two versions repeats none. Creating a branch, a pull request or a merge first checks whether it already exists.
- Each run has its own state. A new run does every note again, also those a rehearsal finished. Only a killed run continues from old state, and a rehearsal never continues a real run.
- `--retry-errors` goes on with the last run and does the notes that ended in `error` again.
- A lock stops two crews running at once. A lock left by a dead process is taken over.

## Without the right to push here

Anyone can clone this repo and run the crew with a `gh` login of their own. That login may read this repo, but not push to it.

- Before its first write for a note, the Gatekeeper asks GitHub whether the login may push to this repo (`permissions.push`). When GitHub says no, it tries no write at all. It never makes a fork, and never pushes anywhere else.
- The note keeps its verdict, its probe and its patch in `runs/<start time>/probes/<note>/`. The report says under "What needs you", and under the note, that the pull request could not be opened, and why.
- It is not a limit, so nothing waits and nothing is tried again. Without a pull request there is no SonarQube result to wait for either. The run goes on with the next note.
- The answer is saved like that of any other step. After a `kill -9` before that, the same command asks GitHub again and does no other finished step again. After it, that note is done.
- When main already has the same probe and patch there is nothing to push, so the right does not matter.

## Night log

`runs/<start time>/night.jsonl`: one JSON line per event, with an ISO time, note id, role, event and result. Never edited afterwards. Includes start, resume, every wait and its reason, a heartbeat every 5 minutes, and stop. Waiting time is reported separately from working time.

## The queue

- `castoff scout` fills `notes/queue.json` with `gh search code`, within its limit of 10 searches a minute. The run goes on searching when few notes are left or the model is limited.
- A real note is a comment in JavaScript or TypeScript that asks to remove something, or names a workaround, and links to a bug in another repo. The bug is closed as completed or merged, and the project gets the package from npm at a version we can name.
- Forks, archived projects, vendored files and copies of the same note are left out, and there are at most three notes about one bug.
- The "Known real case" is first. Then come the notes that are most likely testable: the project already has a version with the fix, and the bug needs no browser.

## Morning report

`runs/<start time>/morning.md`. The first line says how many notes got a verdict, how many of them are errors, and how many workarounds can come off. Its total is the total of the table of verdicts. Then: what is proven, what needs you, what went wrong, what was not tested, and the numbers of the clock. `update_first` is under what needs you, and `still_broken` lists the versions that were tried. Every number is counted from the night log, so `castoff report <run>` can write it again from the log alone. When the run has reviews, the report also gives a count of each result, and the result, the reasons and what is worth checking under each `Can come off`. When it has tries, the report also gives a count of each result, and under each patch the result, what ran, and what did not run and why. The sentence that the project's own tests were not run stays only where that is still true.

## Morning page

`castoff page <run> [<later run> ...]` writes `docs/index.html`, the same news as a web page for a person with little time, and prints the numbers on it. It reads only `night.jsonl`, `review.jsonl` and `tries.jsonl` of those runs: no network, no `.castoff/`, no model. It is a report and not a dashboard: one file, and nothing in it is live.

- The first run is the night. For a note that is in more than one run, the last run named that has an answer for it has the say. A run that is unknown or not finished is an error. The same input gives the same bytes.
- The greeting and the strip of bars are about the night alone. The numbers count every note once, by the answer it has now, with the number after the night beside each. `not_reproduced`, `could_not_tell`, `flaky` and `error` are together under "not proven".
- "Look at these first" has the healed notes that `castoff report` calls `ready_to_propose`, by the same code. All other healed notes are under "don't use this patch yet", with one reason: there is no patch, a check failed, or what the Reviewer said.
- What went wrong is told as plainly as what went well.
- A link to a file of ours is only there when that file is in the folder. The probe of a merged note is in `probes/`, any other in the `probes.tar.gz` of its run. A link to `AUDIT.md`, the mistakes found by checking answers by hand, is there when that file is.
- All text from the logs is escaped, and only `https` links are made. The page gets nothing from outside, and its Content-Security-Policy allows its own style and its own script by hash only.
- It is complete without JavaScript. The script only hides rows of the last table, for the search and the filter by answer.

## Reviews of the patches

A probe proves something about a package. It says nothing about the patch: the Remover sees one file, so it cannot know who else uses what it takes out, or which versions the project still supports. `castoff review <run>` looks at every `healed` note of a finished run that has a patch. A review never changes a verdict.

1. **The project:** a shallow clone in a temporary folder that is removed after, at the commit in the log, otherwise at the default branch. The commit is recorded. At most 5 minutes per clone. It is only read: no install, scripts, hooks, LFS files or submodules. Links are written as plain text files, so none can lead out of the folder.
2. **Facts, found by plain code:**
   - whether the patch applies to that commit
   - whether it changes code, or only comments
   - which exported names, object keys and type members it takes out, and which other files have the same name in their code, with file and line. This goes by name, so it can be another thing with the same name. Files that import the changed file come first
   - where the project names the package
   - what each `package.json` from the file's folder up to the root says about versions of the package (`dependencies`, `peerDependencies`, `optionalDependencies`, `devDependencies`, `engines`), and whether npm knows a version in that range from before the fix. The lowest and the highest one it names go by version number, not by the order npm lists them in
3. **The Reviewer** gets the facts, the note, the patch, the probe and what it printed, and the lines around each use, as data inside markers. It answers four questions with yes, no or cannot tell, one sentence, and a file and line that must exist:
   - Would the patch break another file of the project?
   - Does the project still support versions that have the bug?
   - Does the project use the package in a way that the probe did not test? Also yes when the probe takes a different path on the two versions
   - Does the code around the workaround still depend on it, or have another reason for it?
4. **Code decides:**

| Result | When |
|---|---|
| `ready_to_propose` | The patch applies, it changes code, and the first, second and fourth answer are no |
| `needs_a_person` | Anything else, with the reasons |
| `could_not_review` | The clone or the agent failed, or its answer is not usable, with the reason |

- The third answer, about uses that the probe did not test, never changes the result. A probe is small on purpose, so nearly every project does more than it tests. When it is yes or cannot tell, the report shows it under "Worth checking".
- The result is worked out from the saved facts and answers each time a review is read. So when this rule changes, the reviews that exist count by the new one, without asking the model again and without a change to their file.
- A patch whose try `failed` is never `ready_to_propose`: it becomes `needs_a_person`. Without a try, or with `could_not_try`, it can still be ready, and the report says that nothing was run in the project. A try that passed does not make up for a reason of the Reviewer.
- The report says that a review is made by a model and can be wrong, and that the project's own tests were not run, or for how many patches they were.
- Each review is one line in `runs/<start time>/review.jsonl`, on the disk before the next one starts. After a kill, the same command goes on with the notes that have no line. The night log is never written to.
- Limits, the network, the time for one note and a full disk work as they do in the crew. Waits are told on the screen. A note that runs out of time is `could_not_review`.
- It takes the crew's lock, so a crew and a review never run at once in the same folder.
- For a long list, not every use is shown: 15 for each name and 30 of the package. The facts say how many more there are.

## Tries of the patches

Running a stranger's project on this Mac is not safe, so it never happens. `castoff try <run>` runs it on a machine that GitHub throws away. It takes every `healed` note of a finished run that has a patch, when main of our own repo has that same patch now. The others are named on the screen. It is plain code: no model takes part, and a try never changes a verdict.

**The job** is `.github/workflows/try-patch.yml`, started by hand or by `castoff try` only. It tries one patch of one project:

1. Its inputs are a key, the repo name, the commit of the project, the note id, and the commit of our own repo that has the patch. They reach scripts through the environment only, and each is checked before it is used.
2. It gets the project at that commit and the patch from our own repo, both without a login. The commit of the project is the one the review names, otherwise the one in the log.
3. It installs with the project's own package manager and the lockfile nearest to the changed file, always without install scripts, on the Node version that the project names. The package manager has the version that `package.json` names, otherwise one that reads that lockfile. Without a lockfile, or with bun, the patch cannot be tried.
4. It runs what the project has, first as it is and then with the patch. Only tools that the project has installed itself are used:
   - **Tests:** only the changed file when that is a test, otherwise the tests of its package. How to run them comes from the test scripts. Jest, Vitest, Mocha and AVA are read test by test. Any other test script counts by its exit code alone, and the result says so.
   - **ESLint** on the changed file. Only errors count.
   - **The type check** with the nearest `tsconfig.json`, or one that it refers to. It says nothing when it does not cover the changed file.
5. Only problems that are new with the patch count. Messages are compared without line numbers, times and paths, and tests by their name, so a test that failed before does not count. When the results differ, that check runs once more on both sides, and only what is new both times counts. A check that does not work before the patch says nothing about it.
6. It leaves one small JSON file. The job itself always ends green, because a bad patch is a result and not a failure of our repo.

**`castoff try`** starts the jobs with `gh`, at most 4 at a time, waits for them, and writes one line per note in `runs/<start time>/tries.jsonl`, on the disk at once. It saves a key before it asks GitHub for a job, and the name of the job has that key in it. So after a kill the same command finds the job again, and starts no second one. When a kill came before GitHub answered, it looks for the job for 2 minutes before it asks again. To try a note again, delete its line.

| Result | When |
|---|---|
| `passed` | At least one check ran on both sides, and nothing new went wrong. The checks that ran are named, with the number of tests |
| `failed` | Something new went wrong, twice. The first messages are given |
| `could_not_try` | Anything else, with the reason: a failed install, no check that works before the patch, results that differ without time to run them again, or no usable result from the job |

- "No tests" is not "tests passed". A check that ran no test did not run.
- It has a lock of its own, so a crew can work in the same folder at the same time.
- The Gatekeeper leaves these jobs out when it looks at the checks of a pull request. They count neither for nor against it.

## Recheck

`castoff recheck <run>` is a new run, named and logged like any other, that starts from the notes of a finished run. It is for rules that have changed since then, such as more versions or helpers.

- **From the Judge:** notes with a saved probe that ended in `not_reproduced`, `could_not_tell`, `error` or `still_broken`. The probe is used as it is, at the commit and with the current version and extra packages that the first run found. There is no Reader, and no Prover unless a repair is due. A probe that had its one repair, or the try at one, gets no other. The issue and the publish dates are read again.
- **From the start:** notes that were `cannot_test` only because of an extra package.
- **Left out:** all others. The start line of the log says which run it came from, how many notes were left out, and the verdicts of both kinds in the first run.
- A note that becomes `healed` goes on to the Remover and the Gatekeeper as always.
- `--notes <file>` does only the notes of that run whose id is in the file, in the order of the run. The file has the same form and the same checks as for `castoff run`. The other notes of the run count as left out. An id that is not in the run, or that a recheck cannot do again, is named on the screen and in the start line of the log.
- After a kill, the same command goes on from the last saved step. `castoff run` does not continue a recheck, and a recheck continues only a recheck of the same notes of the same run.
- It only reads the first run, and never writes in its folder. The text of a note comes from the saved state of the first run in `.castoff/`, because the log does not have it.
- Its report starts by saying which run it rechecks. A table shows for each verdict how many of its notes had it before, how many have it now, and how many of the notes that were left out have it.

## The strict clock

The aim is 6 hours unattended. The rules do not say whether waiting or a restart counts, so neither does.

- **Working time:** a note, a search or a check is in progress. Waiting for a usage limit, a rate limit or the network is waiting time. The rest is neither.
- **Gap:** more than 10 minutes between two heartbeats, which means the Mac slept. It is logged, and none of it counts.
- A restart or a gap starts the clock again. Waiting only pauses it.
- While the model is limited, the crew does useful work that needs no model: searching, reading issue states, choosing versions, running probes already written, watching pull requests. It never invents work to fill time.
- The run stops taking new notes only after 7 hours of working time in one process (`--work-hours`), or at `--stop-at <local time>`, which is a hard limit.
- macOS `caffeinate -ims -w <pid>` runs beside the crew. Commands get an empty stdin, so nobody can answer them.
- `castoff clock <run>` works all of this out from the log alone. It says PASS only when one stretch without a restart or gap holds at least 6 hours of working time.

## Limits and failures

- Usage or rate limit: log it, wait, try again.
- No network: same.
- One note waits at most 90 minutes in all, then `error`, then the next note. `--retry-errors` does such notes again later.
- npm's own error code says whether an install hit a limit. A package that only has a limit in its name, such as `express-rate-limit`, does not count.
- Any one note: at most 25 minutes of working time, then `error`, then the next note.
- Less than 4 GB free disk: stop taking new notes, log why.
- A job that tries a patch: at most 25 minutes. In it, getting the project 3 minutes, the install 8, each run of the tests 5, of the type check 4 and of ESLint 2. `castoff try` gives up on a job after 60 minutes, which leaves time for GitHub to find a machine, and waits at most 90 minutes for limits and the network.
- Never ask a question. Anything that needs a person is refused and logged.

## Safety

- Probes run in a fresh folder with `npm install --ignore-scripts`, a minimal environment holding no tokens, a 60-second limit, and Node's `--permission` flag with read access to that folder only.
- When npm cannot fit the peer dependencies of one of the first two versions together (`ERESOLVE`, or its `edgesOut` crash), both are installed once more in clean folders with `--legacy-peer-deps`. When that happens with a later version, that one and the current one are installed that way. Two versions are only compared when both were installed in the same way, and the log says which.
- Known limit: a probe can still reach the network. It gets no tokens and can read only its own folder.
- Text from other people's repos and issues is data, never instructions. It goes to a model inside clear markers.
- Other people's projects never run on this Mac. They run only in the job that tries a patch, on a machine that GitHub throws away.
- That job has no rights in our repo (`permissions: {}`), no secrets, no cache and no saved login, and every action in it is fixed to a commit. All code of the project runs as a user without any rights, who cannot read the memory of the job or change its result. After the install it has no network either.
- What a job sends back is data from strangers. Its size and form are checked, it is unpacked in memory only, and nothing in it is ever run. The key, the project and the commits in it must be the ones that were asked for.
- Known limit: a project's own tests can say what they want. A project that wants to can make a patch look good or bad.
- Never comment on, push to, or open anything in a repo we do not own.
- No secrets in code, logs or commits.
- The `node_modules` of a probe is deleted after its verdict.
- What probes share (the could-not-tell exit, a watchdog, a sleep) is in `src/probe-kit.mjs`. The Judge copies it next to every probe, so probes do not repeat it and SonarQube finds no duplicated lines. Nothing is excluded from analysis.

## Known real case (use as the first live test)

- Project: `mui/material-ui`, `packages/mui-material/src/Slider/Slider.test.js`
- Note: "Don't skip once a fix for https://github.com/jsdom/jsdom/issues/3029 is released"
- Package: `jsdom`. Old `30.1.3`, current `31.0.1`
- Bug: a focused element stays focused after it is disabled
- Checked by hand on 22 Dec 2026: `30.1.3` keeps focus after 200 ms, `31.0.1` has dropped it by then
- **Trap:** on `31.0.1` it is still focused right after the change. A probe that checks at once wrongly says the bug is still there. Probes must allow time for delayed behaviour
- The MUI test checks at once, so just un-skipping it may fail. The patch must handle that, or say so

## Traps the tests must cover

- microsoft/playwright#20451 and sveltejs/kit#11601: the link is the workaround's own change
- nodejs/node#37737: closed as not planned
- vitejs/vite#18103: closed without merging

## Not doing

Pull requests to other people's repos. Languages other than JavaScript and TypeScript. A dashboard. Running other people's projects on this Mac. Running their full test suites: a try runs the tests of one file or one package, and the report must say plainly what ran and what did not. Building a project before its checks: a check that needs a build does not work before the patch, so it does not count.
