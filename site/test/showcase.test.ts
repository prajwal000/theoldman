import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  AFTER_CODE,
  BEFORE_CODE,
  CHECK_FINDINGS,
  CHECK_REPORT,
  EXAMPLE_PATH,
  GUARD_COMMAND,
  GUARD_REASON,
} from '../src/lib/showcase';

// The home page shows what theoldman reports on these examples. Running the committed hook
// bundles on them keeps the page true when a rule or its message changes.
const scripts = fileURLToPath(new URL('../../plugin/scripts/', import.meta.url));
const project = mkdtempSync(join(tmpdir(), 'theoldman-showcase-'));

afterAll(() => {
  rmSync(project, { recursive: true, force: true });
});

function runHook(script: string, input: Record<string, unknown>): unknown {
  const stdout = execFileSync(process.execPath, [join(scripts, script)], {
    cwd: project,
    input: JSON.stringify({
      session_id: 'site-showcase',
      transcript_path: '',
      cwd: project,
      ...input,
    }),
    encoding: 'utf8',
  });
  return stdout.trim() === '' ? undefined : JSON.parse(stdout);
}

function checkFile(lines: string[]): unknown {
  return runHook('check-file.mjs', {
    hook_event_name: 'PostToolUse',
    tool_name: 'Write',
    tool_input: { file_path: join(project, EXAMPLE_PATH), content: `${lines.join('\n')}\n` },
    tool_response: {},
  });
}

describe('home page showcase', () => {
  it('lists exactly what the edit checks report on the before code', () => {
    const output = checkFile(BEFORE_CODE);
    expect(output).toMatchObject({ decision: 'block' });
    const reason = (output as { reason: string }).reason;
    const reported = reason.split('\n').map((line) => {
      const match = /^(OLDMAN-[A-Z]\d{2}) (\S+):(\d+) /.exec(line);
      return { label: match?.[1], path: match?.[2], line: Number(match?.[3]) };
    });
    const shown = CHECK_FINDINGS.map(({ label, line }) => ({ label, path: EXAMPLE_PATH, line }));
    expect(reported.sort((a, b) => a.line - b.line)).toEqual(shown);
    expect(reason.split('\n')).toEqual(CHECK_REPORT);
  });

  it('shows after code that the edit checks pass', () => {
    expect(checkFile(AFTER_CODE)).toBeUndefined();
  });

  it("shows the guard's real reason for blocking the command", () => {
    const output = runHook('guard-bash.mjs', {
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: GUARD_COMMAND },
    });
    expect(output).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: GUARD_REASON,
      },
    });
  });
});
