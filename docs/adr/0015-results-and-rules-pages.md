# 0015. Results and rules pages built from repo data, raw runs on a release

Date: 2026-12-06
Status: Accepted

## Context

The site needs a `/results` page that shows the newest eval results, regressions included, and lets anyone check them against the raw runs. It also needs a `/rules` page that shows every rule. Both must stay true to the repo with no copy to update, and there is no backend (ADR 0004).

Raw runs hold transcripts, diffs and tool output from runs with real credentials. The runner removes credential values (ADR 0007), but a transcript can still quote a secret that a task or the model wrote. `evals/runs/` is gitignored, so the runs need somewhere else to live.

The rule IDs were listed only in the hook source and the private build docs, so the site had no committed source for them.

## Decision

- `/rules` is built from the skill files: the core and topic `SKILL.md` files, and a new `plugin/skills/oldman-rules/rule-ids.md` that lists every rule ID with its action (Block, Fix, Warn, Note) and what it catches. Skills stay the single rule source. A test fails if `rule-ids.md` misses an ID used in the hook source or fixtures, or lists one that does not exist.
- `/results` is built from `evals/results/*.json` at build time. It shows the newest published build results and review results: model, date, Claude Code version, runs, every quality metric with and without theoldman and its verdict, a list of regressions, overhead (tokens, cost, time), and a link to the raw runs. Files ending in `-unpublished.json` are skipped. The build fails on a published file without a raw-runs link, so a page cannot claim results nobody can check.
- Raw runs are published as a zip on a GitHub Release. `pnpm --filter evals run pack-runs -- <results file> --tag <tag>` zips the run folders the results file names, and fails without writing anything if a file matches an OLDMAN-S01 secret pattern or holds the value of a provider credential from the environment. It reports the file and line, never the secret. It then records the release asset URL and the zip's SHA-256 in the results file's new `rawRuns` field. Uploading the zip is a manual `gh release upload`, so nothing is published without the maintainer.
- The zip is written with `node:zlib`, with fixed timestamps, so the same runs give the same bytes and the recorded hash can be checked.
- A test checks that every committed results file is published, matches its schema and has a `rawRuns` link.
- Tests build the site against fixture results by setting `THEOLDMAN_RESULTS_DIR`, so the results page is checked with data before any results are published. Without it the site reads `evals/results/`.

## Consequences

- Rule and results changes reach the site on the next build.
- Publishing results takes one extra step: pack the runs, upload the zip, commit the results file.
- The secret check can refuse a run that holds a false positive. The fix is to leave that run folder out of the results, not to weaken the check.
- Zips over 4 GB or 65,535 files are refused, since the writer has no zip64 support. Curated runs are far below that.
