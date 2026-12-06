import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCHEMA_FILE, validateResults } from '../src/score/results.ts';
import { REVIEW_SCHEMA_FILE } from '../src/score/review-folders.ts';

const resultsDir = new URL('../results/', import.meta.url);
// Files ending in -unpublished.json are local runs that git ignores; the rest are what the site
// publishes. The folder is not in git until the first results are, so a fresh checkout has none.
const published = existsSync(resultsDir)
  ? readdirSync(resultsDir).filter(
      (name) => name.endsWith('.json') && !name.endsWith('-unpublished.json'),
    )
  : [];

describe('committed results', () => {
  it('are published, match their schema and link their raw runs on a release', () => {
    for (const name of published) {
      const results: unknown = JSON.parse(
        readFileSync(fileURLToPath(new URL(name, resultsDir)), 'utf8'),
      );
      const review = name.endsWith('-review.json');
      expect(() => {
        validateResults(results, review ? REVIEW_SCHEMA_FILE : SCHEMA_FILE);
      }, name).not.toThrow();
      expect(results, name).toMatchObject({
        published: true,
        rawRuns: { url: expect.stringMatching(/^https:\/\/github\.com\//) as unknown },
      });
    }
  });
});
