# 0013. CI review gives Claude no shell

Date: 2026-12-05
Status: Accepted

## Context

The first PR review workflow (ADR 0012) gave Claude `Read`, `Grep`, `Glob`, subagents, the inline comment tool and `Bash(gh pr comment:*)`, with `--permission-mode dontAsk`. In the injection tests against it, Claude ran `cat` and `ls` through Bash in every run, although the allow-list named only `gh pr comment`. Claude Code runs read-only commands without asking, even in `dontAsk` mode, and `echo` is one of them, so an injected `echo` command could run too.

The same runs ended before any review: Claude started the reviewer subagent in the background, and the session finished while it ran, so nothing was posted.

## Decision

- Claude gets no shell. `--tools "Read,Grep,Glob,Agent"` leaves only those built-in tools, and the inline comment tool is the one MCP tool allowed. `ENABLE_TOOL_SEARCH=false` loads that tool up front, so tool search is not needed either.
- `--allowedTools` lists only `Agent` and the inline comment tool. Reads need no rule inside the checkout and the `--add-dir` folders, and `dontAsk` denies reads anywhere else, such as `/proc/self/environ`, which holds the job's environment and so its credentials.
- Claude returns the summary comment as structured output (`--json-schema`). A later workflow step posts it with `gh pr comment --body-file`, reading it through `env` into a file, never into the script text.
- `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` makes Claude wait for its subagents, and the prompt asks for them in the foreground.

## Consequences

- A pull request cannot make Claude run a command, whatever it says, because there is no tool to run one with.
- The summary is posted only when Claude's run returns structured output. A failed or cut-off run posts no summary.
- Claude can still read any file in the checkout and in theoldman's two folders. The job keeps no secret in a file there: checkouts do not keep credentials.
