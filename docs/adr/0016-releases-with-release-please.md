# 0016. Releases with release-please and a hand-kept changelog

Date: 2026-12-07
Status: Accepted

## Context

Users install theoldman from git, and Claude Code decides whether an installed copy is out of date from the `version` in `plugin/.claude-plugin/plugin.json`. A pinned version that is not bumped keeps every user on the old copy, however many commits land on `main`. So each release must bump that version and tag the commit.

release-please does this from Conventional Commits, which the repo already uses. By default it also writes `CHANGELOG.md` from the commit titles and puts the new version above the first heading, which here is `## [Unreleased]`. The changelog is written by hand in Keep a Changelog format, for users rather than from commit titles.

The default `GITHUB_TOKEN` can open the release pull request only when the repository allows GitHub Actions to create pull requests, and a pull request it opens does not start other workflows, so the required CI checks do not run on it by themselves. A personal access token avoids that but has to be stored and rotated.

## Decision

- `.github/workflows/release.yml` runs `googleapis/release-please-action`, pinned to a commit SHA, on each push to `main`, with job-level `contents`, `issues` and `pull-requests` write and no shell steps.
- `release-please-config.json` uses the `simple` strategy with `skip-changelog`, bumps `plugin.json` through a `json` extra-file, tags `v<version>` without a component, and starts at `initial-version` 0.1.0 (the default would be 1.0.0).
- It uses the default `GITHUB_TOKEN`, with "Allow GitHub Actions to create and approve pull requests" turned on. A maintainer closes and reopens the release pull request once so CI runs before merging.
- A test keeps `.release-please-manifest.json` and `plugin.json` at the same version and checks the workflow's trigger, permissions and pin.

## Consequences

- Before merging a release pull request, a maintainer moves the `Unreleased` changelog entries under the new version on `main`.
- With the repository setting on, a workflow that has `pull-requests: write` could also approve a pull request. `main` requires passing checks, not approvals, so an approval alone cannot merge anything.
- Changes on `main` reach users only when a release is merged.
