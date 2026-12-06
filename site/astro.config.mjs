import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'astro/config';

// The results page reads every JSON file in this folder at build time. Tests set
// THEOLDMAN_RESULTS_DIR to fixture results, so the page is checked with data before any results
// are published.
const resultsDir =
  process.env.THEOLDMAN_RESULTS_DIR ?? fileURLToPath(new URL('../evals/results', import.meta.url));

export default defineConfig({
  site: 'https://theoldman.dev',
  vite: {
    resolve: { alias: { '@results': resultsDir.replaceAll('\\', '/') } },
  },
});
