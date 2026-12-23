SonarQube Cloud now fails the quality gate on main. Read the open issues yourself from the public API, no token needed:
https://sonarcloud.io/api/issues/search?componentKeys=phoenix-2203_castoff&resolved=false&ps=50

Fix every one of them properly, one commit per issue, each pushed at once. Name the SonarQube rule in the commit message. Add a test where the issue is about behaviour.

- Never use NOSONAR, never mark an issue as accepted or false positive, never change the quality gate, and never exclude files from analysis.
- For the path traversal in src/cli.ts, make the rule real: only read a notes file whose real path is inside the project folder.
- For commands found through PATH, call them by a fixed absolute path.

If you think an issue is wrong, tell me why instead of hiding it.

After pushing, wait for the analysis of the last commit, then show me the gate status and the number of open issues from the API.
