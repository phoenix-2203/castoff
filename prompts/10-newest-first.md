One small fix. Same commit rules as in AGENTS.md. The crew, a review and a `castoff try` may be running in this folder: do not touch runs/, notes/, .castoff/ or their locks. Never use `git add .` or `-A`.

When the current version has the bug, the Judge tries newer versions from low to high and stops at 6 more. A project that is many majors behind never gets to the newest release, so its note ends as `still_broken` although a newer release may be without the bug.

- When there are more newer versions than the limit allows, run the newest one that is on the list first. If it exits 2 three times, go on with the next lower one until one gives a clear answer.
- When that one is without the bug, use what is left of the limit to look for a lower one, from low to high, as now. `updateTo` stays the lowest version that was tested without the bug.
- When that one still has the bug, go on as now until the limit.
- The limit stays 6. When all newer versions fit in the limit, nothing changes, also not the order.
- When versions were left out because of the limit, `still_broken` says how many newer ones were not tested, in the reason and in the report.

Tests, offline: more majors than the limit with only the newest clean, the newest one exits 2 and the one below it is clean, the newest one still has the bug, all fit in the limit and the order is as before, and a kill -9 between two versions.

Update SPEC.md. Finish when the tests and the type check pass, the gate on main is green and there are 0 open issues. Do not run it on a real run. Tell me the commit and the number of tests.
