---
name: init
description: Set up theoldman in this project. Writes .theoldman.json with the detected stack, adds a short theoldman section to CLAUDE.md, and offers to add theoldman's pull request review workflow. Run by the user as /theoldman:init.
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/oldman-init.mjs" *) PowerShell(node "${CLAUDE_PLUGIN_ROOT}/scripts/oldman-init.mjs" *)
---

# Set up theoldman

The setup script has already run. Its report:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/oldman-init.mjs" "${CLAUDE_PROJECT_DIR}"`

Tell the user, in two or three lines, what changed according to the report. Then say they can edit `.theoldman.json` to adjust `stack`, `level` (`quick`, `standard` or `strict`), `disable` and `ignorePaths`.

Then offer the pull request review workflow, which runs theoldman's review on each pull request in GitHub Actions and comments on it:

1. Ask the user whether to add it. If they say no, stop.
2. Ask which provider it should use: the Anthropic API (an API key in a repository secret) or Amazon Bedrock (an AWS role through GitHub OIDC).
3. Run exactly this command, with `anthropic` or `bedrock` for the answer:

   `node "${CLAUDE_PLUGIN_ROOT}/scripts/oldman-init.mjs" --workflow <anthropic|bedrock> "${CLAUDE_PROJECT_DIR}"`

4. Repeat the command's report to the user.

Do not run any other tools and do not change any files yourself.
