# Rehearsal: 3 notes were checked and 1 workaround can come off

Run `rehearsal-2026-12-22T23-37-02.282Z`. It ended because: all notes done.

## What is proven

### Can come off: `mui-slider-jsdom-3029`

- `mui/material-ui`, `packages/mui-material/src/Slider/Slider.test.js`, about https://github.com/jsdom/jsdom/issues/3029
- The bug is in `jsdom 30.1.3`, and gone in `jsdom 31.0.1`, which the project uses (read from package.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/4, merged, after SonarQube and the GitHub checks passed commit cd06d38
- Patch: `runs/rehearsal-2026-12-22T23-37-02.282Z/probes/mui-slider-jsdom-3029/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed both jsdom #3029 workarounds from `Slider.test.js`. I couldn't run the tests, and the formatter check was blocked because shell access is denied in this run.

**Removed**
- The two TODO comments linking to the jsdom issue.
- The `it.skipIf(isJsdom())` skips on these two tests in `prop: disabled`, so both now run in jsdom again:
  - `should not respond to drag events after becoming disabled`
  - `is not focused (visibly) after becoming disabled`

**Adjusted**
- Both tests are now `async`. After `setProps({ disabled: true })`, they check `not.toHaveFocus()` inside `await waitFor(...)`, as the file already does elsewhere, because the fix may not take effect at once.
- With its skip gone, the first test is re-indented to fit on fewer lines.
- No imports were removed. `isJsdom` is still used by other skipped tests, and `waitFor` was already imported.

**To check**
- Run this file in jsdom, and in the browser too if you test there. The two tests should pass with the installed jsdom version. I couldn't confirm that version, because only this one file is in the folder.
- Run Prettier and ESLint on the file, since I formatted it by hand.
````

### Still needed

- `ArnaudBarre/tsl`, `src/rules/noUnnecessaryCondition/noUnnecessaryCondition.test.ts`, about https://github.com/microsoft/TypeScript/issues/37160. The bug is still in `typescript 6.0.2`, which the project uses (read from bun.lock)

## What needs you

- `porsche-design-system/porsche-design-system`, `packages/components/src/utils/validation/getOnlyChildOfKindHTMLElementOrThrow.spec.ts`, about https://github.com/jsdom/jsdom/issues/2998. The probe did not show the bug in `jsdom 26.0.0`, so it proves nothing
- Before you use a patch, run the project's own tests. The probes are about the packages, not about the patches

## What went wrong

- The run was started again 1 time

## What was not tested

No project's own test suite was run, for any note.

## The clock

- start: 2026-12-22 23:37:02 UTC
- end: 2026-12-22 23:43:05 UTC
- longest unbroken stretch: 2 min, with 2 min of working time
- working time: 4 min
- waiting time: 0 s
- gaps: 0
- restarts: 1
- FAIL: the most working time in one stretch without a restart or gap is 2 min, 6 h are needed

## Verdicts

| Verdict | Notes |
|---|---|
| `healed` | 1 |
| `still_broken` | 1 |
| `not_reproduced` | 1 |
| `flaky` | 0 |
| `not_a_workaround` | 0 |
| `not_fixed_upstream` | 0 |
| `cannot_test` | 0 |
| `error` | 0 |

