# theoldman pull request review

A GitHub Actions workflow that runs theoldman's review on every pull request and comments on it. It uses [`anthropics/claude-code-action`](https://github.com/anthropics/claude-code-action) with theoldman's rules, reviewer and verifier subagents, and the prompt in [`prompts/review.md`](prompts/review.md).

There are two templates. Use one:

- [`theoldman-review.yml`](theoldman-review.yml): the Anthropic API, with an API key.
- [`theoldman-review-bedrock.yml`](theoldman-review-bedrock.yml): Amazon Bedrock, with an AWS role through GitHub OIDC. No AWS keys are stored in GitHub.

## Setup

Run `/theoldman:init` in Claude Code and say yes to the review workflow, or copy a template to `.github/workflows/theoldman-review.yml` yourself. Then:

### Anthropic API

1. Add a repository secret `ANTHROPIC_API_KEY` (Settings, Secrets and variables, Actions).
2. Commit the workflow.

### Amazon Bedrock

1. In the AWS account, add an OIDC identity provider with the URL `https://token.actions.githubusercontent.com` and the audience `sts.amazonaws.com`, if the account does not have one.
2. Create a role with the trust policy and the permissions policy below.
3. Add a repository secret `AWS_ROLE_TO_ASSUME` with the role's ARN.
4. Set `aws-region` in the workflow to the region where the account has access to the Claude models.
5. Commit the workflow.

Trust policy. Replace `ACCOUNT_ID`, `OWNER` and `REPO`. It lets only this repository's `pull_request` jobs assume the role:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:OWNER/REPO:pull_request"
        }
      }
    }
  ]
}
```

GitHub repositories created after July 15, 2026 put the owner and repository IDs in the subject, as `repo:OWNER@OWNER_ID/REPO@REPO_ID:...`. For those, use that form. `gh api repos/OWNER/REPO --jq '.owner.id, .id'` prints the two IDs. See [GitHub's OIDC reference](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims).

Permissions policy. The role can only call Claude models:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
      "Resource": [
        "arn:aws:bedrock:*:*:inference-profile/*",
        "arn:aws:bedrock:*:*:foundation-model/*"
      ]
    }
  ]
}
```

To narrow it further, list the inference profile and model ARNs you use instead of `*`.

## What it does

On each pull request that is opened, updated, reopened or marked ready:

1. It checks out theoldman at the commit the workflow pins, outside the workspace.
2. It checks out the pull request, writes its diff and commit messages to files, and replaces `.theoldman.json` and `REVIEW.md` with the base branch's versions.
3. Claude runs theoldman's reviewer and verifier subagents on the diff, with the topic rules that fit the change, and posts an inline comment for each confirmed Critical or Important finding.
4. Claude returns a summary, and the next step posts it as one comment.

The check never fails because of the review. A failed run shows in the job log only.

## Hardening

- Triggers on `pull_request` only, never `pull_request_target` or comments. Drafts and pull requests from forks are skipped.
- The job gets `contents: read` and `pull-requests: write` only. The Bedrock template adds `id-token: write`, for the OIDC token alone.
- It uses the job's own `GITHUB_TOKEN`, limited to those permissions, not the Claude GitHub App.
- No `${{ github.event.* }}` value goes into a `run:` line or the prompt. The pull request number reaches the shell through `env`, and Claude reads the pull request from files. Claude's summary reaches the shell the same way, through `env` and a file.
- Claude has no shell. `--tools` leaves it only `Read`, `Grep`, `Glob` and subagents, plus the inline comment tool, and `--permission-mode dontAsk` denies any other call. It can read only the checkout and theoldman's folders, not the rest of the runner, so not the job's environment. A pull request cannot make it run a command, edit a file or reach the network.
- theoldman's rules come from its `plugin/skills/`, at a pinned commit. Project config (`.theoldman.json`, `REVIEW.md`) comes from the base branch, so a pull request cannot change how it is reviewed. `claude-code-action` also restores `CLAUDE.md` and `.claude/` from the base branch.
- Every action is pinned to a full commit SHA. Checkouts do not keep credentials.

## Upgrading

The templates pin theoldman and each action to a commit. To upgrade, change the `ref:` of the "Check out theoldman" step to a newer theoldman commit, and each `uses:` SHA to the newer release's commit.
