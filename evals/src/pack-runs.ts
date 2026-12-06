// Command-line entry: pnpm --filter evals run pack-runs -- <results file> --tag <release tag>
// Zips the run folders behind a published results file for a GitHub Release and records the zip's
// URL and SHA-256 in the results file. Problems with the input are printed as one message with
// exit code 1. Run with the resolve hook in ts-imports.ts, which the package script loads, so the
// secret patterns come from packages/hooks/src.

import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ConfigError } from './errors.ts';
import { packRuns } from './pack/runs.ts';

const evalsDir = fileURLToPath(new URL('..', import.meta.url));
const repoDir = join(evalsDir, '..');

const USAGE = `Usage: pnpm --filter evals run pack-runs -- <results file> --tag <release tag> [--repo <owner/name>]

  <results file>  a published results file in evals/results/
  --tag           the GitHub Release the zip will be attached to, such as v0.1.0
  --repo          the repository, owner/name (default: the plugin manifest's repository)

Zips every run folder the results name into evals/runs/packed/<results name>-runs.zip, after
checking that no file looks like a secret or holds a provider credential set in this shell, and
adds the zip's release URL and SHA-256 to the results file as rawRuns.`;

function defaultRepo(): string {
  const manifest: unknown = JSON.parse(
    readFileSync(join(repoDir, 'plugin/.claude-plugin/plugin.json'), 'utf8'),
  );
  const url =
    typeof manifest === 'object' && manifest !== null && 'repository' in manifest
      ? manifest.repository
      : undefined;
  const match =
    typeof url === 'string' ? /^https:\/\/github\.com\/([^/]+\/[^/]+?)\/?$/.exec(url) : null;
  if (match?.[1] === undefined)
    throw new ConfigError('Pass --repo: the plugin manifest names no GitHub repository.');
  return match[1];
}

function parse(argv: readonly string[]): ReturnType<typeof parseOptions> {
  try {
    return parseOptions(argv[0] === '--' ? argv.slice(1) : [...argv]);
  } catch (error) {
    throw new ConfigError(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
  }
}

function parseOptions(args: string[]) {
  return parseArgs({
    args,
    strict: true,
    allowPositionals: true,
    options: {
      tag: { type: 'string' },
      repo: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });
}

function main(): void {
  const { values, positionals } = parse(process.argv.slice(2));
  if (values.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  const [file, ...extra] = positionals;
  if (file === undefined || extra.length > 0) {
    throw new ConfigError(`Name one results file.\n\n${USAGE}`);
  }
  if (values.tag === undefined) throw new ConfigError(`--tag is required.\n\n${USAGE}`);
  const packed = packRuns({
    resultsFile: resolve(file),
    runsDir: join(evalsDir, 'runs'),
    outDir: join(evalsDir, 'runs', 'packed'),
    repo: values.repo ?? defaultRepo(),
    tag: values.tag,
    env: process.env,
  });
  const zipFile = relative(repoDir, packed.zipFile);
  process.stdout.write(
    `Packed ${String(packed.files)} files from ${String(packed.folders)} run folders into ${zipFile}\n` +
      `SHA-256 ${packed.sha256}\n` +
      `Recorded ${packed.url} in ${relative(repoDir, resolve(file))}.\n` +
      `Upload it with: gh release upload ${values.tag} "${zipFile}"\n`,
  );
}

try {
  main();
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  process.stderr.write(`pack-runs: ${error.message}\n`);
  process.exitCode = 1;
}
