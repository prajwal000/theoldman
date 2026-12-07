# theoldman

Senior-developer rules, guards and reviews for Claude Code.

theoldman makes Claude write and review code the way a strict senior developer would. It gives Claude short rules for each task, blocks risky actions before they run, checks each edit for filler comments and unsafe code, and has the change reviewed before Claude says it is done. Its rules target TypeScript and JavaScript projects: Node, Next.js, React, Prisma and Postgres.

Full documentation, source and changelog: https://github.com/prajwal000/theoldman

## Install

Requires Claude Code 2.1.332 or later and Node 22.13+.

```text
/plugin marketplace add prajwal000/theoldman
/plugin install theoldman@theoldman
/theoldman:init
```

## Commands

- `/theoldman:init` writes `.theoldman.json` with the stack found in `package.json` and adds a short theoldman section to `CLAUDE.md`. It then offers to add a pull request review workflow. It never overwrites a file.
- `/theoldman:review` reviews the current branch against the default branch and reports confirmed findings.
- `/theoldman:docs` checks the README, `.env.example`, ADRs and CHANGELOG against the code and proposes fixes.
- `/theoldman:off` and `/theoldman:on` pause and resume the rules, edit checks and review. The guards stay on.

## What it runs

Every hook runs `node` on a script in `scripts/`, with no shell. The scripts use only Node built-ins and have no dependencies. They are bundled from the TypeScript source in the repository, without minification.

| Event                             | Script              | What it does                                                                                                                                                            |
| --------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SessionStart                      | `session-start.mjs` | Gives Claude a summary of the core rules and the project's stack.                                                                                                       |
| UserPromptSubmit                  | `prompt-router.mjs` | Adds up to four rule lines that match the prompt's topic, found by keyword.                                                                                             |
| PreToolUse on Bash and PowerShell | `guard-bash.mjs`    | Blocks force-push or deleting the main branch, `--no-verify`, `rm -rf` outside the project, destructive commands on a non-local database, and writes to settings files. |
| PreToolUse on Write and Edit      | `guard-write.mjs`   | Blocks writing `.env` files, private keys, secrets, and theoldman's or Claude Code's settings files.                                                                    |
| PostToolUse on Write and Edit     | `check-file.mjs`    | Checks the added lines for filler comments, commented-out code, `any`, `console.log`, empty `catch` blocks and `debugger`.                                              |
| Stop                              | `stop-review.mjs`   | Writes the session's diff to a file and asks Claude to have it reviewed by the `oldman-reviewer` and `oldman-verifier` subagents, which can only read files.            |

The commands run `oldman-init.mjs`, `oldman-review-diff.mjs` and `oldman-pause.mjs` from the same folder.

## What it reads, writes and sends

- It reads the project's files, `package.json` and `.theoldman.json`, and runs local `git` commands that only read the repository, such as `diff`, `log`, `ls-files` and `rev-parse`. They run without a shell and with git's network protocols turned off.
- It writes only inside the project: session state and diffs under `.theoldman/` (which ignores itself in git), and, when you run `/theoldman:init`, `.theoldman.json`, a section in `CLAUDE.md` and, if you agree, a GitHub Actions workflow.
- It makes no network calls and sends no data anywhere. It collects no telemetry.
- Findings name the rule, file and line. A detected secret is never repeated.

## License

MIT
