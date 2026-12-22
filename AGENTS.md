# Working rules

SPEC.md is the contract. If something in it cannot work, stop and say so instead of working around it.

- One small logical change per commit.
- Push to origin right after every commit.
- Run `npm run typecheck` and `npm test` before each commit.
- Write plain commit messages that say what changed.
- Never rewrite history: no amend, rebase or force push.
- Never commit secrets.
