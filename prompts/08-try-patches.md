Same commit rules and limits as before. A recheck is running in this folder while you work: do not touch runs/, notes/, .castoff/ or its lock, and do not touch ~/nightshift/castoff-check.

First, as its own commit: the Reader once answered `react@17` as a package name, and the note became an error. When a name in its answer ends in a version, take the version off. Any other bad answer stays an error.

Then the main part. The report has to say "the project's own tests were not run" for every patch, because running a stranger's project on this Mac is not safe. It can run on a throwaway GitHub machine instead.

Build a Tester and one command: `castoff try <run>`. It is plain code, no model. It takes every `healed` note of a finished run that has a patch and whose patch is on main of our own repo.

1. A workflow, `.github/workflows/try-patch.yml`, started by hand only (`workflow_dispatch`), in our own repo. It tries one patch of one project.
   - `permissions: {}`, no secrets, no caches, no saved git login, 25 minutes at most, fixed versions of any action. Inputs reach scripts through the environment, never inside the script text, and are checked: repo name, 40-character commit, note id.
   - It gets the project at the commit the review or the log names, and the patch from our own repo at a commit that is an input.
   - It installs with the project's own package manager and lockfile, always without install scripts.
   - It runs what the project has, on the project as it is and again with the patch: the type check with the nearest tsconfig, ESLint on the changed file, and the tests: only the changed file when that is a test, otherwise the tests of its package. Only tools the project has installed itself, never one downloaded for the occasion. Each has its own time limit.
   - It compares: only problems that are new with the patch count. Messages are compared without line numbers, times and paths. A test that failed before does not count against the patch. When the results differ, that check is run once more on both sides, and it counts only when it differs in the same way again.
   - It leaves one small JSON file as an artifact. The job itself always ends green: a bad patch is a result, not a failure of our repo.
2. `castoff try <run>` starts these jobs with gh, at most 4 at a time, waits, reads the artifacts and writes one line per note in `runs/<run>/tries.jsonl`. It continues after kill -9 without starting a job twice. What comes back is data from strangers: check its form and its size, and never run it.
   - `passed`: at least one check ran on both sides, and nothing new went wrong. Name the checks that ran.
   - `failed`: something new went wrong. Give the first messages.
   - `could_not_try`: with the reason, such as a failed install or no check that works before the patch.
   "No tests" is not "tests passed". Say exactly what ran.
3. A patch is `ready_to_propose` only when the Reviewer says so and the try did not fail. Without a try, or with `could_not_try`, it can still be ready, and the report says that nothing was run in the project.
4. The report shows the try under each patch, and a count of the three results. Keep the sentence that the project's own tests were not run only where that is still true.
5. The Gatekeeper must not see these jobs as checks of a pull request.
6. Update SPEC.md, also "Safety", "Limits" and "Not doing".

Tests, all offline: each of the three results, a test that fails before and after, a result that differs once and not again, an install that fails, an artifact that is missing, too large or not what it should be, inputs that try to break out of the script, a kill -9 between starting and reading a job, and a report without tries that stays as it was.

When it is all green, try the workflow once on GitHub with the known MUI case only, and tell me what ran and what it said. Do not run `castoff try` on a real run. Finish when tests, type check and the gate on main are green with 0 open issues. Tell me the commit, the number of tests, and anything not done.
