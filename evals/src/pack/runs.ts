// Packs the run folders behind a published results file into one zip for a GitHub Release, and
// records the zip's URL and SHA-256 in the results file. The runner already scrubs credentials as
// it writes; this is the last check before the files are public, so it refuses to pack a file that
// matches a secret pattern (OLDMAN-S01) or holds the value of a provider credential set in the
// environment, and never prints the value it found.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanSecrets } from '../../../packages/hooks/src/rules/secrets.js';
import { ConfigError } from '../errors.ts';
import type { Env } from '../provider.ts';
import { SCHEMA_FILE, validateResults } from '../score/results.ts';
import { secretVarsIn } from '../secrets.ts';
import { zip, type ZipEntry } from './zip.ts';

const REVIEW_SCHEMA_FILE = fileURLToPath(
  new URL('../../schema/review-results.schema.json', import.meta.url),
);

export interface PackOptions {
  readonly resultsFile: string;
  readonly runsDir: string;
  readonly outDir: string;
  /** GitHub repository as owner/name. */
  readonly repo: string;
  /** The release the zip will be uploaded to. */
  readonly tag: string;
  readonly env: Env;
}

export interface Packed {
  readonly zipFile: string;
  readonly url: string;
  readonly sha256: string;
  readonly files: number;
  readonly folders: number;
}

const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const TAG = /^[A-Za-z0-9_.-]+$/;
// Run folders are named by the runner; anything else could reach outside evals/runs.
const FOLDER = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const MAX_LISTED = 20;

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readResults(file: string): { results: JsonObject; schemaFile: string } {
  let results: unknown;
  try {
    results = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new ConfigError(`Cannot read ${file} as JSON: ${String(error)}`);
  }
  if (!isObject(results)) throw new ConfigError(`${file} does not hold a results object.`);
  const schemaFile = results['kind'] === 'review' ? REVIEW_SCHEMA_FILE : SCHEMA_FILE;
  validateResults(results, schemaFile);
  return { results, schemaFile };
}

/** Every run folder a build or review results file names, sorted, each once. */
export function runFoldersOf(results: JsonObject): string[] {
  const items = results['kind'] === 'review' ? results['prs'] : results['tasks'];
  const folders = new Set<string>();
  for (const item of Array.isArray(items) ? items : []) {
    const conditions = isObject(item) ? item['conditions'] : undefined;
    for (const condition of isObject(conditions) ? Object.values(conditions) : []) {
      const names = isObject(condition) ? condition['runFolders'] : undefined;
      for (const name of Array.isArray(names) ? names : []) {
        if (typeof name === 'string') folders.add(name);
      }
    }
  }
  return [...folders].sort();
}

function collect(runsDir: string, folders: readonly string[]): ZipEntry[] {
  const entries: ZipEntry[] = [];
  for (const folder of folders) {
    const root = join(runsDir, folder);
    if (!FOLDER.test(folder)) {
      throw new ConfigError(`The results name a run folder "${folder}" that is not a plain name.`);
    }
    if (!existsSync(root) || !statSync(root).isDirectory()) {
      throw new ConfigError(`The run folder ${folder} is not in ${runsDir}.`);
    }
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name);
      const name = `${folder}/${relative(root, path).replaceAll('\\', '/')}`;
      if (entry.isSymbolicLink())
        throw new ConfigError(`${name} is a link; pack only plain files.`);
      if (entry.isFile()) entries.push({ name, data: readFileSync(path) });
    }
  }
  return entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Where the files hold something that looks like a secret: file, line and kind, never the value. */
export function secretProblems(entries: readonly ZipEntry[], env: Env): string[] {
  return entries.flatMap(({ name, data }) => {
    const text = data.toString('utf8');
    return [
      ...scanSecrets(text).map(
        (finding) => `${name}:${String(finding.line)} looks like ${finding.kind} (OLDMAN-S01)`,
      ),
      ...secretVarsIn(text, env).map((variable) => `${name} contains the value of ${variable}`),
    ];
  });
}

/** Zips the results' run folders and records the zip in the results file. */
export function packRuns(options: PackOptions): Packed {
  if (!REPO.test(options.repo))
    throw new ConfigError(`--repo must be owner/name, not "${options.repo}".`);
  if (!TAG.test(options.tag)) throw new ConfigError(`"${options.tag}" is not a release tag.`);
  const { results, schemaFile } = readResults(options.resultsFile);
  if (results['published'] !== true) {
    throw new ConfigError(
      `${basename(options.resultsFile)} is not published. Only results from runs marked --publish, on an API key, get public raw runs.`,
    );
  }
  const folders = runFoldersOf(results);
  const entries = collect(options.runsDir, folders);
  const problems = secretProblems(entries, options.env);
  if (problems.length > 0) {
    const more =
      problems.length > MAX_LISTED ? `\n...and ${String(problems.length - MAX_LISTED)} more` : '';
    throw new ConfigError(
      `Not packed: these files may hold a secret.\n${problems.slice(0, MAX_LISTED).join('\n')}${more}\nRemove or redact them, or score the results without those runs, then pack again.`,
    );
  }

  const zipName = `${basename(options.resultsFile, '.json')}-runs.zip`;
  const archive = zip(entries, new Date(`${String(results['date'])}T00:00:00Z`));
  mkdirSync(options.outDir, { recursive: true });
  const zipFile = join(options.outDir, zipName);
  writeFileSync(zipFile, archive);

  const sha256 = createHash('sha256').update(archive).digest('hex');
  const url = `https://github.com/${options.repo}/releases/download/${options.tag}/${zipName}`;
  const updated = { ...results, rawRuns: { url, sha256 } };
  validateResults(updated, schemaFile);
  writeFileSync(options.resultsFile, `${JSON.stringify(updated, null, 2)}\n`);
  return { zipFile, url, sha256, files: entries.length, folders: folders.length };
}
