Read SPEC.md and AGENTS.md again. Same commit rules, and the same limits as in the last prompt: work in this folder, do not touch ~/nightshift/castoff-check, and change nothing in the runs/ and notes/ files that are there now.

Why: the Judge compares two versions only, and picks the old one by the day the issue was closed. An issue is often closed long after the fix came out, so that version already has the fix and the probe finds no bug. The highest version of that day can also be from a newer major than the one the project uses. And "still broken" does not say whether a newer release has the fix.

1. More versions. When the first two do not give `healed`, the Judge runs the same probe, unchanged, on more versions of the package under test. The extra packages stay the same.
   - Below the current version, until one shows the bug: the highest stable release on the day the issue was opened, then the first stable release of the major the project uses, then the last stable release of the major before it.
   - Above the current version, only when the current one shows the bug: the highest stable release of the same major, then of each later major, from low to high, until one does not show it.
   - Skip versions that were run already. At most 6 more for one note. Three runs each. An install that fails is logged, and the next version is tried.
2. `healed` now means: a version older than the current one exits 1 three times, and the current one exits 0 three times. "Older" is by version number, never by date. A newer version that shows the bug never counts. If an older version is flaky it does not count.
3. New verdict `update_first`: the current version exits 1 three times, and a newer stable one exits 0 three times. The report names that version as "the first one we tested without the bug", not as the first one with the fix. No patch and no pull request: it goes under `What needs you`.
4. `still_broken` stays for when no newer version we tested is without the bug. The report lists which versions were tried.
5. Versions are chosen first, then a repair is considered: the one repair only happens when no pair of versions gave a clear answer.
6. Helper packages. Today a note is `cannot_test` when the project does not name an extra package the probe needs, such as jsdom. For an extra package only, never the one under test, use the highest stable version that runs on our Node, and log and report it as "a helper, not from the project". It is the same for every version tested.
7. `castoff recheck <run>`: a new run, named and logged like any other, that starts from the notes of a finished run.
   - Notes with a saved probe that ended in `not_reproduced`, `could_not_tell`, `error` or `still_broken`: use that probe as it is and start at the Judge. No Reader, no Prover unless a repair is due.
   - Notes that were `cannot_test` only because of an extra package: do them from the start.
   - All other notes are left out. The log says which run it came from, and how many notes were left out.
   - A note that becomes `healed` goes on to the Remover and the Gatekeeper as always.
   - It continues after kill -9 like a normal run. It never writes in the folder of the first run.
8. The report of a recheck starts by saying which run it rechecks, and shows for each verdict how many notes it had before and has now.
9. Update SPEC.md, also "The one rule" and "Words".

Never put project names or known answers into the code. I tried the idea by hand on the saved probes and will compare.

Tests, all offline: the closing-day version already has the fix and an earlier one has the bug; the old version is of a newer major than the current one; the current version has the bug and a newer one does not; no newer version is clean; a flaky older version; an install that fails in the middle; the limit of 6; a helper package; a recheck that is killed between two versions; and a recheck that leaves the first run's folder unchanged.

Finish all of it before you say it is done: tests and type check pass, the gate on main is green, 0 open issues. Fix code, never mark, skip or exclude an issue. Do not run it on a real run. Tell me the commit, the number of tests, and anything not done.

Two more things. First, fix the cause you found of "A note that takes too long is an error" failing now and then: when the time runs out between two steps, the saved reason must still say that the note took too long. Do this as its own commit, before the rest. Second, `castoff review` is running on last night's run in this folder while you work. Leave it and its lock alone, and do not touch runs/.
