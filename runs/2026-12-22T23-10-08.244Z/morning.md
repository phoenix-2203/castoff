# 2 notes were checked and 2 workarounds can come off

Run `2026-12-22T23-10-08.244Z`. It ended because: all notes done.

## What is proven

### Can come off: `mui-slider-jsdom-3029`

- `mui/material-ui`, `packages/mui-material/src/Slider/Slider.test.js`, about https://github.com/jsdom/jsdom/issues/3029
- The bug is in `jsdom 30.1.3`, and gone in `jsdom 31.0.1`, which the project uses (read from package.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/2, merged, after SonarQube and the GitHub checks passed commit 4cae69d
- Patch: `runs/2026-12-22T23-10-08.244Z/probes/mui-slider-jsdom-3029/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the jsdom #3029 workaround from `packages/mui-material/src/Slider/Slider.test.js`. I haven't run the tests, lint or formatter.

**Removed**
- Both TODO comments linking to the issue.
- The `it.skipIf(isJsdom())` skips on these two tests in `prop: disabled`, so they run in jsdom again:
  - `should not respond to drag events after becoming disabled`
  - `is not focused (visibly) after becoming disabled`

**Changed for timing**
- Both tests are now `async`. After `setProps({ disabled: true })`, they check for lost focus with `await waitFor(...)`, as this file already does elsewhere.
- Dropping the skip wrapper also re-indented the first test's body.

No imports or helpers became unused: `isJsdom` is still used by other skipped tests, and `waitFor` was already imported.

**To check**
- Run this file in jsdom and confirm both tests pass. The workspace contains only this file, so I couldn't confirm that the installed jsdom version has the fix.
- The first test now sends its `touchMove` after the wait, not immediately after disabling. It still checks that a disabled slider ignores the drag, but no longer in the instant right after disabling.
````

### Can come off: `msw-parse-multipart-data-jsdom-2555-2c2ff4`

- `mswjs/msw`, `src/core/utils/internal/parse-multipart-data.test.ts`, about https://github.com/jsdom/jsdom/issues/2555
- The bug is in `jsdom 28.0.0`, and gone in `jsdom 31.0.1`, which the project uses (read from pnpm-lock.yaml). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/3, merged, after SonarQube and the GitHub checks passed commit fb51e78
- Patch: `runs/2026-12-22T23-10-08.244Z/probes/msw-parse-multipart-data-jsdom-2555-2c2ff4/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
In `src/core/utils/internal/parse-multipart-data.test.ts`, I removed the "Workaround: JSDOM does not have `Blob.text`" comment and its link to the issue. It appeared only once. No imports or helpers became unused.

**What I restored:** the workaround had left the test checking only the uploaded file's name. It now also checks the contents with `expect(await file.text()).toBe('file content')`. I kept the name check because it is still valid. The three tests that share this helper now expect 4 assertions instead of 3.

**What to check:**
- **Run this test file:** nothing has been run or type-checked.
- **The new assertion is my reconstruction:** the original code from before the workaround wasn't available. I took the expected text, `file content`, from the request body in the test.
- **The `as File` cast:** `parse-multipart-data.ts` isn't in this folder, so I couldn't confirm that `parsed?.file as File` matches the parser's return type.
- **The jsdom version:** I couldn't confirm it here. If the tests fail with `file.text is not a function`, the installed jsdom, or the copy Vitest uses, doesn't have the fix yet.
````

## What needs you

- Before you use a patch, run the project's own tests. The probes are about the packages, not about the patches

## What went wrong

Nothing.

## What was not tested

No project's own test suite was run, for any note.

## The clock

- start: 2026-12-22 23:10:08 UTC
- end: 2026-12-22 23:18:19 UTC
- longest unbroken stretch: 8 min, with 8 min of working time
- working time: 8 min
- waiting time: 0 s
- gaps: 0
- restarts: 0
- FAIL: the most working time in one stretch without a restart or gap is 8 min, 6 h are needed

## Verdicts

| Verdict | Notes |
|---|---|
| `healed` | 2 |
| `still_broken` | 0 |
| `not_reproduced` | 0 |
| `flaky` | 0 |
| `not_a_workaround` | 0 |
| `not_fixed_upstream` | 0 |
| `cannot_test` | 0 |
| `error` | 0 |

