import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConfigError } from '../src/errors.ts';
import { packRuns, runFoldersOf } from '../src/pack/runs.ts';
import { zip } from '../src/pack/zip.ts';
import { aggregate, type Results, validateResults } from '../src/score/results.ts';

/** Reads a zip back through its central directory, checking each entry's CRC. */
function unzip(archive: Buffer): Map<string, string> {
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const files = new Map<string, string>();
  let at = archive.readUInt32LE(end + 16);
  for (let index = 0; index < archive.readUInt16LE(end + 10); index++) {
    const size = archive.readUInt32LE(at + 20);
    const nameLength = archive.readUInt16LE(at + 28);
    const local = archive.readUInt32LE(at + 42);
    const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const data = inflateRawSync(archive.subarray(start, start + size));
    expect(crc32(data)).toBe(archive.readUInt32LE(at + 16));
    files.set(archive.subarray(at + 46, at + 46 + nameLength).toString('utf8'), data.toString());
    at += 46 + nameLength + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
  }
  return files;
}

// Built at run time, so no file in the repository holds a secret-shaped string.
const GITHUB_TOKEN = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
const API_KEY_VALUE = 'plain-looking-credential-0042';

const results = (folders: { with: string; without: string }, published = true): Results => ({
  schemaVersion: 1,
  createdAt: '2026-12-06T12:00:00.000Z',
  date: '2026-12-06',
  label: 'sonnet-5-5',
  published,
  provider: { name: 'anthropic', auth: 'api-key' },
  models: {
    ANTHROPIC_MODEL: 'claude-sonnet-5-5',
    ANTHROPIC_DEFAULT_SONNET_MODEL: 'claude-sonnet-5-5',
    used: ['claude-sonnet-5-5'],
  },
  claudeCode: '2.1.332',
  notes: [],
  tasks: [
    {
      id: 'login-rate-limit',
      title: 'Rate-limit failed sign-ins',
      conditions: {
        with: aggregate([{ fillerComments: 0 }], 0, [folders.with]),
        without: aggregate([{ fillerComments: 2 }], 0, [folders.without]),
      },
    },
  ],
});

let root = '';
let runsDir = '';
let outDir = '';
let resultsFile = '';

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function pack(env: Record<string, string> = {}): ReturnType<typeof packRuns> {
  return packRuns({ resultsFile, runsDir, outDir, repo: 'owner/repo', tag: 'v0.1.0', env });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'theoldman-pack-'));
  runsDir = join(root, 'runs');
  outDir = join(root, 'packed');
  resultsFile = join(root, '2026-12-06-sonnet-5-5.json');
  write(join(runsDir, 'run-a', 'plan.json'), '{"condition":"with"}\n');
  write(join(runsDir, 'run-a', 'with-1', 'transcript.jsonl'), '{"type":"result"}\n');
  write(join(runsDir, 'run-b', 'without-1', 'diff.patch'), '+const a = 1;\n');
  write(join(runsDir, 'not-listed', 'plan.json'), '{}\n');
  write(resultsFile, `${JSON.stringify(results({ with: 'run-a', without: 'run-b' }), null, 2)}\n`);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('zip', () => {
  it('gives the same bytes for the same files, and reads back to them', () => {
    const entries = [
      { name: 'a/one.txt', data: Buffer.from('first\n') },
      { name: 'a/b/two.json', data: Buffer.from('{"two":2}\n'.repeat(50)) },
    ];
    const archive = zip(entries, new Date('2026-12-06T00:00:00Z'));
    expect(zip(entries, new Date('2026-12-06T00:00:00Z')).equals(archive)).toBe(true);
    expect(unzip(archive)).toEqual(
      new Map([
        ['a/one.txt', 'first\n'],
        ['a/b/two.json', '{"two":2}\n'.repeat(50)],
      ]),
    );
  });
});

describe('packRuns', () => {
  it('zips exactly the run folders the results name and records the zip in the results', () => {
    const packed = pack();
    const archive = readFileSync(packed.zipFile);
    expect([...unzip(archive).keys()]).toEqual([
      'run-a/plan.json',
      'run-a/with-1/transcript.jsonl',
      'run-b/without-1/diff.patch',
    ]);
    expect(packed).toMatchObject({ files: 3, folders: 2 });
    const sha256 = createHash('sha256').update(archive).digest('hex');
    const written: unknown = JSON.parse(readFileSync(resultsFile, 'utf8'));
    expect(written).toMatchObject({
      rawRuns: {
        url: 'https://github.com/owner/repo/releases/download/v0.1.0/2026-12-06-sonnet-5-5-runs.zip',
        sha256,
      },
    });
    expect(() => {
      validateResults(written);
    }).not.toThrow();
  });

  it('refuses a file that matches a secret pattern, naming the file and line but not the secret', () => {
    write(
      join(runsDir, 'run-a', 'with-1', 'transcript.jsonl'),
      `{"type":"start"}\n{"text":"token ${GITHUB_TOKEN}"}\n`,
    );
    const error = (() => {
      try {
        pack();
      } catch (caught) {
        return caught;
      }
      return undefined;
    })();
    expect(error).toBeInstanceOf(ConfigError);
    const message = (error as ConfigError).message;
    expect(message).toContain(
      'run-a/with-1/transcript.jsonl:2 looks like a GitHub token (OLDMAN-S01)',
    );
    expect(message).not.toContain(GITHUB_TOKEN);
    expect(existsSync(outDir)).toBe(false);
    expect(readFileSync(resultsFile, 'utf8')).not.toContain('rawRuns');
  });

  it('refuses a file that holds the value of a provider credential set in the environment', () => {
    write(join(runsDir, 'run-b', 'without-1', 'stderr.log'), `auth failed for ${API_KEY_VALUE}\n`);
    expect(() => pack({ ANTHROPIC_API_KEY: API_KEY_VALUE })).toThrow(
      'run-b/without-1/stderr.log contains the value of ANTHROPIC_API_KEY',
    );
    expect(() => pack({ ANTHROPIC_API_KEY: API_KEY_VALUE })).not.toThrow(API_KEY_VALUE);
    expect(existsSync(outDir)).toBe(false);
  });

  it('packs only published results', () => {
    write(resultsFile, JSON.stringify(results({ with: 'run-a', without: 'run-b' }, false)));
    expect(() => pack()).toThrow('is not published');
  });

  it('refuses run folder names that could reach outside the runs folder', () => {
    write(resultsFile, JSON.stringify(results({ with: 'run-a', without: '../outside' })));
    expect(() => pack()).toThrow('not a plain name');
  });

  it('checks the repository and tag it builds the URL from', () => {
    expect(() =>
      packRuns({ resultsFile, runsDir, outDir, repo: 'owner', tag: 'v1', env: {} }),
    ).toThrow('--repo');
    expect(() =>
      packRuns({ resultsFile, runsDir, outDir, repo: 'owner/repo', tag: 'v1/../x', env: {} }),
    ).toThrow('not a release tag');
  });
});

describe('runFoldersOf', () => {
  it('reads the run folders of every PR in review results, each once', () => {
    const review = {
      kind: 'review',
      prs: [
        {
          conditions: { with: { runFolders: ['review-b'] }, without: { runFolders: ['review-a'] } },
        },
        { conditions: { with: { runFolders: ['review-b'] } } },
      ],
    };
    expect(runFoldersOf(review)).toEqual(['review-a', 'review-b']);
  });
});
