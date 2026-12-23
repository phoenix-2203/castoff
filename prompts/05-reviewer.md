Read SPEC.md and AGENTS.md first. Same commit rules: one small change per commit, each pushed at once, pull main first. The crew's pull requests are landing on main while you work, so pull often.

Where to work: this folder, ~/nightshift/castoff. Last night's run here is finished. Never change, commit or delete anything in runs/ or notes/ (they are untracked on purpose for now): add files to git by name, never with `git add .` or `-A`. Another run is going in ~/nightshift/castoff-check: do not touch that folder.

Why: the probe proves something about a package. It says nothing about the patch. The Remover sees one file only, so it cannot know who else uses what it takes out, or which versions the project still supports.

Build a Reviewer, and one command: `castoff review <run>`. It looks at every `healed` note of a finished run that has a patch.

1. Get the project: a shallow clone, for reading only, in a temporary folder that is removed after. No install, no scripts, no hooks, no LFS files, no submodules, and no links that lead out of the folder. Use the commit the note was read at if the log has it, otherwise the default branch, and record the commit. At most 5 minutes per clone.
2. Facts first, found by plain code:
   - does the patch still apply to that commit
   - does it change code, or only comments
   - which exported names, object keys and type members it takes out, and which other files still use them (file and line)
   - which versions of the package the project says it supports (dependencies, peerDependencies, engines), and whether that range allows versions from before the fix
3. Then the Reviewer, an Omega agent that uses the same model provider as the Reader, so it asks Tirion in ask mode. Show it the facts, the note, the patch, the probe and the lines around each use, as data inside the usual markers. It answers these questions, each with yes, no or cannot tell, and one sentence that names a file and line:
   - Would the patch break another file of the project?
   - Does the project still support versions that have the bug?
   - Does the project use the package in a way that the probe did not test, such as another mode, entry point or component? Say so also when the probe itself takes a different path on the two versions.
   - Does the code around the workaround still depend on it, or have another reason for it?
4. Plain code decides, not the model:
   - `ready_to_propose`: the patch applies, it changes code, and all four answers are no
   - `needs_a_person`: anything else, with the reasons
   - `could_not_review`: the clone or the agent failed, with the reason
   A review never changes a verdict.
5. Write each review as one line in `runs/<run>/review.jsonl`, flushed at once. If the command is killed, running it again goes on with the notes that have no line yet. Never write to night.jsonl. Waits for limits work as they do in the crew.
6. `castoff report <run>` shows the reviews when the file is there: a count of each, and the result and reasons under each `Can come off`. Without the file the report stays exactly as it is now. The first line of the report must give all notes that got a verdict, and say how many of them were errors, so that the total matches the table.
7. `castoff review` ends by printing the three counts and one line per note.
8. Update SPEC.md.

Do not put project names or special cases from any run into the code or the prompts of the Reviewer. The results will be compared with a check done by hand, so do not try to guess what that check found.

Tests, all offline, with made-up projects: a removed name that another file uses, a supported range that includes old versions, a patch that changes only comments, a patch that no longer applies, a clean case, a failed clone, an answer from the agent that is not usable, a link that leads out of the folder, and a kill -9 between two reviews. Also one that the report of a run without reviews keeps its old sections.

Finish the whole of this before you say it is done: all tests pass, the type check passes, the gate on main is green and there are 0 open issues. If a SonarQube issue comes up, fix the code; never mark, skip or exclude it. Do not run the command on a real run. When it is ready, tell me the commit, the number of tests, and anything from this list that is not done.
