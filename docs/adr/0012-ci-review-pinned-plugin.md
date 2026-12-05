# 0012. CI review loads theoldman from a pinned checkout

Date: 2026-12-05
Status: Accepted

## Context

The PR review workflow (ADR 0003) needs theoldman's rules, subagents and review prompt in the job. `claude-code-action` can install plugins with its `plugin_marketplaces` and `plugins` inputs, but it accepts only a marketplace URL ending in `.git`, so the plugin cannot be pinned to a commit and every run would use whatever theoldman's default branch holds.

Without a `github_token` input, the action exchanges the job's OIDC token for a Claude GitHub App token, which needs `id-token: write` on every workflow, not only the Bedrock one.

`/theoldman:init` writes the workflow, but an installed plugin is only the `plugin/` folder, so the templates in `action/` are not on the user's disk.

## Decision

- The workflow checks out theoldman with `actions/checkout` at a full commit SHA, moves it out of the workspace, and loads it with `--plugin-dir` and `--append-system-prompt-file`. Upgrading means changing that SHA, like an action pin.
- The workflow passes `github_token: ${{ secrets.GITHUB_TOKEN }}`, so the token is limited to the job's `permissions` and only the Bedrock template asks for `id-token: write`.
- The init script bundles both templates as text (esbuild's `text` loader for `.yml`), so `action/` stays the one source and the staleness check catches a template changed without a rebuild.
- theoldman's own `self-review.yml` loads the plugin from the pull request's base commit instead of a pinned one, so a pull request cannot change the rules it is reviewed by.

## Consequences

- A template must pin a theoldman commit that already has `action/prompts/review.md`, so it is updated after the commit it points to exists.
- Review comments come from `github-actions[bot]`, not the Claude app.
- The init bundle grows by the size of the two templates.
