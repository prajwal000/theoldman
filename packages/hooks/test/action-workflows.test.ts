import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The review workflows hold the Anthropic key or an AWS role and read text from pull requests,
// so the hardening rules are checked on the files themselves, line by line.
const repoRoot = new URL('../../../', import.meta.url);
const read = (path: string): string =>
  readFileSync(new URL(path, repoRoot), 'utf8').replaceAll('\r\n', '\n');

const WORKFLOWS = [
  'action/theoldman-review.yml',
  'action/theoldman-review-bedrock.yml',
  '.github/workflows/self-review.yml',
];
const SHA = /^[0-9a-f]{40}$/;

/** The lines of the job's `permissions:` block, as `name: value`, without comments. */
function jobPermissions(text: string): string[] {
  const block = /\n {4}permissions:\n((?: {6}.*\n)+)/.exec(text)?.[1] ?? '';
  return block
    .split('\n')
    .map((line) => line.replace(/\s+#.*$/, '').trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

describe.each(WORKFLOWS)('%s', (path) => {
  const text = read(path);
  const lines = text.split('\n');

  it('runs on pull_request only, and skips drafts and forks', () => {
    expect(text).toMatch(/^on:\n {2}pull_request:\n/m);
    expect(text).not.toMatch(
      /pull_request_target|pull_request_review|workflow_run|issue_comment|workflow_dispatch/,
    );
    expect(text).toContain(
      'if: github.event.pull_request.draft == false && github.event.pull_request.head.repo.full_name == github.repository',
    );
    expect(text).not.toContain('allow_fork_prs');
  });

  it('grants contents: read and pull-requests: write only, plus id-token: write for Bedrock', () => {
    expect(text).toMatch(/^permissions: \{\}$/m);
    const extra = path.includes('bedrock') ? ['id-token: write'] : [];
    expect(jobPermissions(text)).toEqual(['contents: read', 'pull-requests: write', ...extra]);
    expect(text.match(/permissions:/g)).toHaveLength(2);
  });

  it('pins every action to a full commit SHA', () => {
    const uses = lines.filter((line) => /^\s*(?:- )?uses:/.test(line));
    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses) {
      expect(line).toMatch(/uses: [\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    }
  });

  it('uses event values only in the job condition, env and the base ref, never in run or prompt', () => {
    const allowed = [
      /^ {4}if: /,
      /^ {10}[A-Z_]+: \$\{\{ github\.event\.pull_request\.number \}\}$/,
      /^ {10}ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}$/,
    ];
    const uses = lines.filter((line) => line.includes('github.event'));
    for (const line of uses) {
      expect(
        allowed.some((pattern) => pattern.test(line)),
        line,
      ).toBe(true);
    }
    expect(text).not.toMatch(/\$\{\{\s*(?:github\.head_ref|inputs\.)/);
    // Claude's own output is the one step output used, and only as an env value.
    const stepOutputs = lines.filter((line) => /\$\{\{\s*steps\./.test(line));
    expect(stepOutputs).toEqual([
      '          OUTPUT: ${{ steps.review.outputs.structured_output }}',
    ]);
  });

  it('checks out without keeping credentials, and gives Claude no shell', () => {
    expect(text.match(/actions\/checkout@/g)?.length).toBe(
      text.match(/persist-credentials: false/g)?.length,
    );
    expect(text).toContain('--permission-mode dontAsk');
    expect(text).toContain('--tools "Read,Grep,Glob,Agent"');
    expect(text).toContain(
      '--allowedTools "Agent,mcp__github_inline_comment__create_inline_comment"',
    );
    expect(text).not.toMatch(/Bash\(|PowerShell\(/);
    expect(text).toContain("CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1'");
    expect(text).toContain("ENABLE_TOOL_SEARCH: 'false'");
    expect(text.match(/continue-on-error: true/g)).toHaveLength(2);
    expect(text).toContain('github_token: ${{ secrets.GITHUB_TOKEN }}');
    expect(text).not.toMatch(
      /show_full_output|display_report|allowed_bots|allowed_non_write_users/,
    );
  });

  it("posts Claude's summary from a file, never from the script text", () => {
    expect(text).toContain('--json-schema \'{"type":"object","properties":{"summary"');
    expect(text).toContain("if: steps.review.outputs.structured_output != ''");
    expect(text).toContain(
      `printf '%s' "$OUTPUT" | jq -r '.summary' > "$RUNNER_TEMP/theoldman-summary.md"`,
    );
    expect(text).toContain(
      'gh pr comment "$PR_NUMBER" --body-file "$RUNNER_TEMP/theoldman-summary.md"',
    );
  });

  it('restores project config from the base branch before the review', () => {
    expect(text).toContain('for file in .theoldman.json REVIEW.md; do');
    expect(text).toContain('git show "HEAD^1:$file" > "$file"');
    expect(text.indexOf('REVIEW.md; do')).toBeLessThan(text.indexOf('claude-code-action@'));
  });
});

describe('workflow templates', () => {
  it('pin theoldman to the same full commit and load its plugin and prompt', () => {
    for (const path of WORKFLOWS.slice(0, 2)) {
      const text = read(path);
      expect(text).toContain('repository: prajwal000/theoldman');
      expect(/^ {10}ref: (\S+)$/m.exec(text)?.[1]).toMatch(SHA);
      expect(text).toContain('--plugin-dir ${{ runner.temp }}/theoldman/plugin');
      expect(text).toContain(
        '--append-system-prompt-file ${{ runner.temp }}/theoldman/action/prompts/review.md',
      );
    }
    expect(existsSync(new URL('action/prompts/review.md', repoRoot))).toBe(true);
  });

  it('differ only in the provider: id-token, AWS credentials and use_bedrock', () => {
    const anthropic = read(WORKFLOWS[0] ?? '');
    const bedrock = read(WORKFLOWS[1] ?? '');
    expect(anthropic).toContain('anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}');
    expect(anthropic).not.toMatch(/id-token|aws-actions|use_bedrock/);
    expect(bedrock).not.toContain('anthropic_api_key');
    expect(bedrock).toContain('aws-actions/configure-aws-credentials@');
    expect(bedrock).toContain('role-to-assume: ${{ secrets.AWS_ROLE_TO_ASSUME }}');
    const job = (text: string): string => text.slice(text.indexOf('    steps:'));
    const withoutProvider = (text: string): string =>
      job(text)
        .replace(/ {6}- name: Configure AWS credentials\n(?: {8}.*\n)+\n/, '')
        .replace(/ {10}(?:anthropic_api_key|use_bedrock): .*\n/, '');
    expect(withoutProvider(bedrock)).toBe(withoutProvider(anthropic));
  });
});
