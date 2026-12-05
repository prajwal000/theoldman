// src/entries/oldman-init.ts
import { appendFileSync, lstatSync, mkdirSync, readFileSync as readFileSync2, writeFileSync } from "node:fs";
import { join as join2 } from "node:path";

// ../../action/theoldman-review.yml
var theoldman_review_default = `# theoldman pull request review, with the Anthropic API.
# Copy to .github/workflows/theoldman-review.yml and add an ANTHROPIC_API_KEY repository secret.
# Setup and the hardening this file keeps: https://github.com/prajwal000/theoldman/tree/main/action
name: theoldman review

on:
  pull_request:
    types: [opened, synchronize, ready_for_review, reopened]

permissions: {}

concurrency:
  group: theoldman-review-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  review:
    name: theoldman review
    # Forks and drafts are skipped. The action skips forks too, but this saves the runner.
    if: github.event.pull_request.draft == false && github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions:
      contents: read # to read the code and the commit messages
      pull-requests: write # to post the review comments
    steps:
      # theoldman's rules, subagents and review prompt, pinned to a commit. Change the SHA to upgrade.
      - name: Check out theoldman
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          repository: prajwal000/theoldman
          ref: f759f3232aaf45a4ea935b7e634933e63e97f90b
          path: .theoldman-ci
          persist-credentials: false

      # Out of the workspace, so the pull request's files can never mix with it.
      - name: Move theoldman out of the workspace
        run: mv .theoldman-ci "$RUNNER_TEMP/theoldman"

      # The merge commit and its parents: the first parent is the base it was built on.
      - name: Check out the pull request
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 2
          persist-credentials: false

      # theoldman's hooks need Node 22 or later.
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
        with:
          node-version: 22

      # The review reads these files. Event values reach this step only through env.
      - name: Prepare the review inputs
        env:
          PR_NUMBER: \${{ github.event.pull_request.number }}
          GH_TOKEN: \${{ github.token }}
        run: |
          set -euo pipefail
          out="$RUNNER_TEMP/theoldman-pr"
          mkdir -p "$out"
          git diff HEAD^1 HEAD > "$out/diff.patch"
          gh api "repos/$GITHUB_REPOSITORY/pulls/$PR_NUMBER/commits?per_page=100" \\
            --jq '.[] | "commit \\(.sha)\\n\\(.commit.message)\\n"' > "$out/commits.txt"
          # Project config comes from the base branch, never from the pull request.
          for file in .theoldman.json REVIEW.md; do
            rm -f -- "$file"
            if git cat-file -e "HEAD^1:$file" 2>/dev/null; then
              git show "HEAD^1:$file" > "$file"
            fi
          done

      - name: Review
        id: review
        uses: anthropics/claude-code-action@55f40d5a5f8e26ab89392273c9ba4aa91db07a19 # v1.0.295
        # The review only comments. A failed run never fails the check.
        continue-on-error: true
        env:
          # Claude waits for its subagents instead of ending while they run.
          CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1'
          # The inline comment tool is loaded up front, so Claude needs no tool search.
          ENABLE_TOOL_SEARCH: 'false'
        with:
          anthropic_api_key: \${{ secrets.ANTHROPIC_API_KEY }}
          # The job's own token, limited to the permissions above.
          github_token: \${{ secrets.GITHUB_TOKEN }}
          prompt: |
            Review this pull request as your instructions describe.
            The review inputs are in \${{ runner.temp }}/theoldman-pr.
            theoldman's plugin is in \${{ runner.temp }}/theoldman/plugin.
          # Claude gets no shell. --tools leaves only these built-in tools. Reads need no rule
          # inside the checkout and the --add-dir folders, and dontAsk denies every other call
          # that --allowedTools does not list, reads elsewhere included. The summary comes back
          # as JSON.
          claude_args: |
            --model sonnet
            --permission-mode dontAsk
            --tools "Read,Grep,Glob,Agent"
            --plugin-dir \${{ runner.temp }}/theoldman/plugin
            --append-system-prompt-file \${{ runner.temp }}/theoldman/action/prompts/review.md
            --add-dir \${{ runner.temp }}/theoldman
            --add-dir \${{ runner.temp }}/theoldman-pr
            --allowedTools "Agent,mcp__github_inline_comment__create_inline_comment"
            --json-schema '{"type":"object","properties":{"summary":{"type":"string"}},"required":["summary"],"additionalProperties":false}'

      # Claude's summary reaches the shell only through env and a file, never the script text.
      - name: Post the summary comment
        if: steps.review.outputs.structured_output != ''
        continue-on-error: true
        env:
          OUTPUT: \${{ steps.review.outputs.structured_output }}
          PR_NUMBER: \${{ github.event.pull_request.number }}
          GH_TOKEN: \${{ github.token }}
        run: |
          set -euo pipefail
          printf '%s' "$OUTPUT" | jq -r '.summary' > "$RUNNER_TEMP/theoldman-summary.md"
          gh pr comment "$PR_NUMBER" --body-file "$RUNNER_TEMP/theoldman-summary.md"
`;

// ../../action/theoldman-review-bedrock.yml
var theoldman_review_bedrock_default = `# theoldman pull request review, with Amazon Bedrock through GitHub OIDC.
# Copy to .github/workflows/theoldman-review.yml, add an AWS_ROLE_TO_ASSUME repository secret
# and set aws-region below. Setup, the IAM policy and the trust policy:
# https://github.com/prajwal000/theoldman/tree/main/action
name: theoldman review

on:
  pull_request:
    types: [opened, synchronize, ready_for_review, reopened]

permissions: {}

concurrency:
  group: theoldman-review-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  review:
    name: theoldman review
    # Forks and drafts are skipped. The action skips forks too, but this saves the runner.
    if: github.event.pull_request.draft == false && github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions:
      contents: read # to read the code and the commit messages
      pull-requests: write # to post the review comments
      id-token: write # only for the OIDC token AWS exchanges for the role's credentials
    steps:
      # theoldman's rules, subagents and review prompt, pinned to a commit. Change the SHA to upgrade.
      - name: Check out theoldman
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          repository: prajwal000/theoldman
          ref: f759f3232aaf45a4ea935b7e634933e63e97f90b
          path: .theoldman-ci
          persist-credentials: false

      # Out of the workspace, so the pull request's files can never mix with it.
      - name: Move theoldman out of the workspace
        run: mv .theoldman-ci "$RUNNER_TEMP/theoldman"

      # The merge commit and its parents: the first parent is the base it was built on.
      - name: Check out the pull request
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 2
          persist-credentials: false

      # theoldman's hooks need Node 22 or later.
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
        with:
          node-version: 22

      # The review reads these files. Event values reach this step only through env.
      - name: Prepare the review inputs
        env:
          PR_NUMBER: \${{ github.event.pull_request.number }}
          GH_TOKEN: \${{ github.token }}
        run: |
          set -euo pipefail
          out="$RUNNER_TEMP/theoldman-pr"
          mkdir -p "$out"
          git diff HEAD^1 HEAD > "$out/diff.patch"
          gh api "repos/$GITHUB_REPOSITORY/pulls/$PR_NUMBER/commits?per_page=100" \\
            --jq '.[] | "commit \\(.sha)\\n\\(.commit.message)\\n"' > "$out/commits.txt"
          # Project config comes from the base branch, never from the pull request.
          for file in .theoldman.json REVIEW.md; do
            rm -f -- "$file"
            if git cat-file -e "HEAD^1:$file" 2>/dev/null; then
              git show "HEAD^1:$file" > "$file"
            fi
          done

      - name: Configure AWS credentials
        uses: aws-actions/configure-aws-credentials@dc15517bef6b1d2dbba9c6871a971c61ecfbc08e # v6.3.2
        with:
          role-to-assume: \${{ secrets.AWS_ROLE_TO_ASSUME }}
          # The region where your account has access to the Claude models.
          aws-region: us-east-1

      - name: Review
        id: review
        uses: anthropics/claude-code-action@55f40d5a5f8e26ab89392273c9ba4aa91db07a19 # v1.0.295
        # The review only comments. A failed run never fails the check.
        continue-on-error: true
        env:
          # Claude waits for its subagents instead of ending while they run.
          CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1'
          # The inline comment tool is loaded up front, so Claude needs no tool search.
          ENABLE_TOOL_SEARCH: 'false'
        with:
          use_bedrock: 'true'
          # The job's own token, limited to the permissions above.
          github_token: \${{ secrets.GITHUB_TOKEN }}
          prompt: |
            Review this pull request as your instructions describe.
            The review inputs are in \${{ runner.temp }}/theoldman-pr.
            theoldman's plugin is in \${{ runner.temp }}/theoldman/plugin.
          # Claude gets no shell. --tools leaves only these built-in tools. Reads need no rule
          # inside the checkout and the --add-dir folders, and dontAsk denies every other call
          # that --allowedTools does not list, reads elsewhere included. The summary comes back
          # as JSON.
          claude_args: |
            --model sonnet
            --permission-mode dontAsk
            --tools "Read,Grep,Glob,Agent"
            --plugin-dir \${{ runner.temp }}/theoldman/plugin
            --append-system-prompt-file \${{ runner.temp }}/theoldman/action/prompts/review.md
            --add-dir \${{ runner.temp }}/theoldman
            --add-dir \${{ runner.temp }}/theoldman-pr
            --allowedTools "Agent,mcp__github_inline_comment__create_inline_comment"
            --json-schema '{"type":"object","properties":{"summary":{"type":"string"}},"required":["summary"],"additionalProperties":false}'

      # Claude's summary reaches the shell only through env and a file, never the script text.
      - name: Post the summary comment
        if: steps.review.outputs.structured_output != ''
        continue-on-error: true
        env:
          OUTPUT: \${{ steps.review.outputs.structured_output }}
          PR_NUMBER: \${{ github.event.pull_request.number }}
          GH_TOKEN: \${{ github.token }}
        run: |
          set -euo pipefail
          printf '%s' "$OUTPUT" | jq -r '.summary' > "$RUNNER_TEMP/theoldman-summary.md"
          gh pr comment "$PR_NUMBER" --body-file "$RUNNER_TEMP/theoldman-summary.md"
`;

// src/lib/input.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseJson(raw) {
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return void 0;
  }
}

// src/lib/config.ts
var CONFIG_FILE = ".theoldman.json";

// src/lib/output.ts
function say(text) {
  return { exitCode: 0, stdout: `${text}
`, stderr: "" };
}
function failOpen(message) {
  return { exitCode: 1, stdout: "", stderr: `theoldman: ${message}
` };
}
function writeOutput(output, io) {
  if (output.stdout !== "") io.stdout.write(output.stdout);
  if (output.stderr !== "") io.stderr.write(output.stderr);
  io.exitCode = output.exitCode;
}
function runHook(handler, io = process) {
  let output;
  try {
    output = handler();
  } catch (error) {
    output = failOpen(`internal error: ${error instanceof Error ? error.message : String(error)}`);
  }
  writeOutput(output, io);
}

// src/lib/stack.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
var MARKERS = [
  ["typescript", ["typescript"]],
  ["nextjs", ["next"]],
  ["react", ["react"]],
  ["prisma", ["prisma", "@prisma/client"]],
  ["express", ["express"]],
  ["vitest", ["vitest"]],
  ["jest", ["jest"]]
];
var DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies"
];
function detectStack(projectDir) {
  let raw;
  try {
    raw = readFileSync(join(projectDir, "package.json"), "utf8");
  } catch {
    return [];
  }
  const manifest = parseJson(raw);
  if (!isRecord(manifest)) return [];
  const names = new Set(
    DEPENDENCY_FIELDS.flatMap((field) => {
      const dependencies = manifest[field];
      return isRecord(dependencies) ? Object.keys(dependencies) : [];
    })
  );
  return MARKERS.filter(([, packages]) => packages.some((name) => names.has(name))).map(
    ([id]) => id
  );
}

// src/entries/oldman-init.ts
var HEADING = "## theoldman";
var SECTION = [
  HEADING,
  "",
  "This project uses the theoldman plugin. Its rules are in the plugin skills, and `.theoldman.json` holds the settings.",
  "",
  "- Guards block force-pushes to main, `--no-verify`, deletes outside the project, destructive commands on non-local databases, writes to `.env` and key files, and secrets.",
  "- Edits are checked for comment and code-quality problems, and changed code is reviewed by the reviewer and verifier subagents before Claude finishes.",
  "- `/theoldman:off` pauses the checks and the review (the guards stay on); `/theoldman:on` turns them back on.",
  ""
].join("\n");
var WORKFLOW_DIRS = [".github", "workflows"];
var WORKFLOW = `${WORKFLOW_DIRS.join("/")}/theoldman-review.yml`;
var PROVIDERS = {
  anthropic: {
    template: theoldman_review_default,
    next: "Add an ANTHROPIC_API_KEY repository secret, then commit the file."
  },
  bedrock: {
    template: theoldman_review_bedrock_default,
    next: "Add an AWS_ROLE_TO_ASSUME repository secret and set aws-region in the file, then commit it. The IAM and trust policies for the role are in theoldman's action/README.md."
  }
};
function kind(path) {
  try {
    const stats = lstatSync(path);
    if (stats.isSymbolicLink()) return "link";
    return stats.isFile() ? "file" : stats.isDirectory() ? "dir" : "other";
  } catch {
    return "missing";
  }
}
function writeConfig(projectDir) {
  const path = join2(projectDir, CONFIG_FILE);
  if (kind(path) !== "missing") return `Kept the existing ${CONFIG_FILE}.`;
  const stack = detectStack(projectDir);
  writeFileSync(path, `${JSON.stringify({ level: "standard", stack }, null, 2)}
`, { flag: "wx" });
  return stack.length > 0 ? `Wrote ${CONFIG_FILE} with the stack detected from package.json: ${stack.join(", ")}.` : `Wrote ${CONFIG_FILE}; no stack was detected from package.json, so "stack" is empty.`;
}
function addSection(projectDir) {
  const path = join2(projectDir, "CLAUDE.md");
  const found = kind(path);
  if (found !== "missing" && found !== "file")
    return "Left CLAUDE.md alone: it is not a regular file.";
  const text = found === "file" ? readFileSync2(path, "utf8") : "";
  if (text.split(/\r?\n/).includes(HEADING)) return "CLAUDE.md already has a theoldman section.";
  const gap = text === "" ? "" : text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  appendFileSync(path, gap + SECTION);
  return found === "file" ? "Added a theoldman section to CLAUDE.md." : "Created CLAUDE.md with a theoldman section.";
}
function writeWorkflow(projectDir, provider) {
  let dir = projectDir;
  for (const name of WORKFLOW_DIRS) {
    dir = join2(dir, name);
    const found = kind(dir);
    if (found === "missing") mkdirSync(dir);
    else if (found !== "dir") return `Did not write ${WORKFLOW}: ${name} is not a regular folder.`;
  }
  const path = join2(dir, "theoldman-review.yml");
  if (kind(path) !== "missing") return `Kept the existing ${WORKFLOW}.`;
  writeFileSync(path, PROVIDERS[provider].template, { flag: "wx" });
  return `Wrote ${WORKFLOW}. ${PROVIDERS[provider].next}`;
}
runHook(() => {
  const args = process.argv.slice(2);
  if (args[0] === "--workflow") {
    const [, provider = "", projectDir2 = process.cwd()] = args;
    if (provider !== "anthropic" && provider !== "bedrock")
      return failOpen("usage: oldman-init.mjs --workflow anthropic|bedrock [project dir]");
    return say(writeWorkflow(projectDir2, provider));
  }
  const [projectDir = process.cwd()] = args;
  return say([writeConfig(projectDir), addSection(projectDir)].join("\n"));
});
