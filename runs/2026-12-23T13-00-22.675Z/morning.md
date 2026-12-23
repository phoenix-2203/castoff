# Recheck of `2026-12-23T00-46-03.481Z`: 3 notes got a verdict (0 errors) and 0 workarounds can come off

Run `2026-12-23T13-00-22.675Z`. It ended because: all notes done.

This run does 3 notes of the run `2026-12-23T00-46-03.481Z` again. 192 notes were left out, and nothing about those has changed.

| Verdict | Before | Now | Left out |
|---|---|---|---|
| `healed` | 0 | 0 | 33 |
| `update_first` | 0 | 3 | 0 |
| `still_broken` | 3 | 0 | 57 |
| `not_reproduced` | 0 | 0 | 62 |
| `could_not_tell` | 0 | 0 | 0 |
| `flaky` | 0 | 0 | 0 |
| `not_a_workaround` | 0 | 0 | 9 |
| `not_fixed_upstream` | 0 | 0 | 0 |
| `cannot_test` | 0 | 0 | 24 |
| `error` | 0 | 0 | 7 |

## What is proven

No workaround was proven to be unnecessary.

## What needs you

- Update first: `erickeller/lxdhub`, `packages/api/src/app.controller.spec.ts`, about https://github.com/facebook/jest/issues/1377. The bug is in `jest 24.8.0`, which the project uses (read from packages/api/package.json). The first one we tested without the bug is `jest 30.5.2`. Versions tried: `19.0.2` has the bug, `24.8.0` has the bug, `24.9.0` has the bug, `25.5.4` could not tell, `26.6.3` could not tell, `27.5.1` could not tell, `28.1.3` could not tell, `30.5.2` does not have it
- Update first: `erickeller/lxdhub`, `packages/api/src/image/image.service.spec.ts`, about https://github.com/facebook/jest/issues/1377. The bug is in `jest 24.8.0`, which the project uses (read from packages/api/package.json). The first one we tested without the bug is `jest 30.5.2`. Versions tried: `19.0.2` has the bug, `24.8.0` has the bug, `24.9.0` has the bug, `25.5.4` has the bug, `26.6.3` has the bug, `27.5.1` has the bug, `28.1.3` has the bug, `30.5.2` does not have it
- Update first: `tz1and/tezland-react-app`, `src/setupTests.ts`, about https://github.com/jsdom/jsdom/issues/2555. The bug is in `jsdom 21.1.0`, which the project uses (read from yarn.lock). The first one we tested without the bug is `jsdom 31.3.0`. Versions tried: `21.1.0` has the bug, `21.1.2` has the bug, `22.1.0` has the bug, `23.2.0` has the bug, `24.1.3` has the bug, `25.0.1` has the bug, `28.0.0` has the bug, `31.3.0` does not have it

## What went wrong

Nothing.

## What was not tested

No project's own test suite was run, for any note.

## The clock

- start: 2026-12-23 13:00:22 UTC
- end: 2026-12-23 13:12:30 UTC
- longest unbroken stretch: 12 min, with 12 min of working time
- working time: 12 min
- waiting time: 0 s
- gaps: 0
- restarts: 0
- FAIL: the most working time in one stretch without a restart or gap is 12 min, 6 h are needed

## Verdicts

| Verdict | Notes | Of these with a repaired probe |
|---|---|---|
| `healed` | 0 | 0 |
| `update_first` | 3 | 0 |
| `still_broken` | 0 | 0 |
| `not_reproduced` | 0 | 0 |
| `could_not_tell` | 0 | 0 |
| `flaky` | 0 | 0 |
| `not_a_workaround` | 0 | 0 |
| `not_fixed_upstream` | 0 | 0 |
| `cannot_test` | 0 | 0 |
| `error` | 0 | 0 |

