import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Claude Code uses the version in plugin.json to tell whether an installed copy is out of date,
// so every release must bump it. release-please bumps it together with its own manifest.
const repoRoot = new URL('../../../', import.meta.url);
const read = (path: string): string =>
  readFileSync(new URL(path, repoRoot), 'utf8').replaceAll('\r\n', '\n');
const readJson = (path: string): unknown => JSON.parse(read(path));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

describe('release-please setup', () => {
  const config = readJson('release-please-config.json');
  const manifest = readJson('.release-please-manifest.json');
  const plugin = readJson('plugin/.claude-plugin/plugin.json');

  it('keeps the manifest version equal to the plugin.json version', () => {
    const version = isRecord(manifest) ? manifest['.'] : undefined;
    expect(Object.keys(isRecord(manifest) ? manifest : {})).toEqual(['.']);
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(plugin).toMatchObject({ version });
  });

  it('keeps plugin.json in the format release-please writes, so a release changes only the version', () => {
    const text = read('plugin/.claude-plugin/plugin.json');
    expect(text).toBe(`${JSON.stringify(plugin, null, 2)}\n`);
  });

  it('bumps plugin.json, tags v<version>, and leaves the hand-kept changelog alone', () => {
    expect(config).toMatchObject({
      'include-component-in-tag': false,
      'include-v-in-tag': true,
      'skip-changelog': true,
      packages: {
        '.': {
          'extra-files': [
            { type: 'json', path: 'plugin/.claude-plugin/plugin.json', jsonpath: '$.version' },
          ],
        },
      },
    });
  });
});

describe('.github/workflows/release.yml', () => {
  const text = read('.github/workflows/release.yml');

  it('runs on pushes to main only', () => {
    expect(text).toMatch(/^on:\n {2}push:\n {4}branches: \[main\]\n\n/m);
    expect(text).not.toMatch(/pull_request|workflow_run|issue_comment|workflow_dispatch/);
  });

  it('grants only what release-please needs, at job level', () => {
    expect(text).toMatch(/^permissions: \{\}$/m);
    const block = /\n {4}permissions:\n((?: {6}.*\n)+)/.exec(text)?.[1] ?? '';
    const granted = block.split('\n').map((line) => line.replace(/\s+#.*$/, '').trim());
    expect(granted.filter(Boolean)).toEqual([
      'contents: write',
      'issues: write',
      'pull-requests: write',
    ]);
  });

  it('pins every action to a full commit SHA and runs no shell', () => {
    const uses = text.split('\n').filter((line) => /^\s*(?:- )?uses:/.test(line));
    expect(uses).toHaveLength(1);
    expect(uses[0]).toMatch(
      /uses: googleapis\/release-please-action@[0-9a-f]{40} # v\d+\.\d+\.\d+$/,
    );
    expect(text).not.toMatch(/^\s*(?:- )?run:/m);
  });
});
