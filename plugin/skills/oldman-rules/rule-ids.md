# Rule IDs

theoldman's hooks report each finding with a rule ID, the file and the line. What each ID catches and what happens:

- **Block**: the command or write does not run, and Claude is told why.
- **Fix**: Claude is asked to fix it before going on.
- **Warn**: Claude is told; nothing is required.
- **Note**: listed when Claude finishes, for the summary or the reviewer.

## Comments

Checked after each edit, on the lines Claude added.

| ID         | Action | Catches                                                                           |
| ---------- | ------ | --------------------------------------------------------------------------------- |
| OLDMAN-C01 | Fix    | Change narration in a comment, such as `// Added`, `// Updated to` or `// Fixed`. |
| OLDMAN-C02 | Warn   | A comment that repeats the line below it.                                         |
| OLDMAN-C03 | Fix    | Commented-out code.                                                               |
| OLDMAN-C04 | Fix    | `TODO`, `FIXME` or `HACK` without an issue, owner or link.                        |
| OLDMAN-C05 | Fix    | Banner or divider comments.                                                       |
| OLDMAN-C06 | Warn   | More than one comment line per five added lines of code in a file.                |

## Quality

Checked after each edit, on the lines Claude added.

| ID         | Action | Catches                                                           |
| ---------- | ------ | ----------------------------------------------------------------- |
| OLDMAN-Q01 | Fix    | `any` in TypeScript.                                              |
| OLDMAN-Q02 | Fix    | `console.log` or `console.debug` outside scripts, CLIs and tests. |
| OLDMAN-Q03 | Fix    | An empty `catch` block.                                           |
| OLDMAN-Q04 | Fix    | `debugger`.                                                       |

## Guard

Checked before a command, write or edit runs, for both the Bash and PowerShell tools.

| ID         | Action | Catches                                                                                                              |
| ---------- | ------ | -------------------------------------------------------------------------------------------------------------------- |
| OLDMAN-G01 | Block  | Force-pushing or deleting `main`, `master` or the default branch.                                                    |
| OLDMAN-G02 | Block  | Skipping git hooks with `--no-verify`.                                                                               |
| OLDMAN-G03 | Block  | `rm -rf` or `Remove-Item -Recurse -Force` on a path outside the project.                                             |
| OLDMAN-G04 | Block  | Destructive database commands, such as `DROP TABLE` or `prisma migrate reset`, against a database that is not local. |
| OLDMAN-G05 | Block  | Writing a `.env` file, except `.env.example`.                                                                        |
| OLDMAN-G06 | Block  | Writing a private key file.                                                                                          |
| OLDMAN-G07 | Block  | The docs-writer subagent writing anything but documentation files.                                                   |
| OLDMAN-G08 | Block  | Claude pausing or resuming theoldman itself.                                                                         |
| OLDMAN-G09 | Block  | Claude changing theoldman's or Claude Code's settings.                                                               |
| OLDMAN-S01 | Block  | A secret in a written file or a command. The finding never repeats the secret.                                       |

## Docs

Checked on the session's changes when Claude finishes.

| ID         | Action | Catches                                                               |
| ---------- | ------ | --------------------------------------------------------------------- |
| OLDMAN-D01 | Fix    | Code reads an environment variable that `.env.example` does not list. |
| OLDMAN-D02 | Note   | Routes changed with no change to their API docs.                      |
| OLDMAN-D03 | Note   | A new dependency with no ADR or stated reason.                        |
| OLDMAN-D04 | Note   | Scripts or setup files changed with no README change.                 |
