// Data for the /results page: the newest published build results and review results, and how
// each metric moved with theoldman against without it. Results files come from the eval scorer,
// which validates them against evals/schema/; this reads only the fields the page shows, and
// fails the build if one is missing, so a broken file cannot publish a misleading page.

export type Format = 'count' | 'percent' | 'usd' | 'minutes' | 'tokens';

interface Metric {
  readonly key: string;
  readonly label: string;
  /** Which way is an improvement; overhead metrics have none. */
  readonly better: 'lower' | 'higher' | null;
  readonly format: Format;
}

/** better: theoldman improved it; worse: a regression; overhead: what it costs, not judged. */
export type Verdict = 'better' | 'worse' | 'same' | 'overhead';

export interface Row {
  readonly label: string;
  readonly format: Format;
  readonly without: number | null;
  readonly with: number | null;
  readonly verdict: Verdict | null;
}

export interface ResultsView {
  readonly kind: 'build' | 'review';
  readonly file: string;
  readonly date: string;
  readonly model: string;
  readonly modelsUsed: readonly string[];
  readonly claudeCode: string;
  readonly provider: string;
  /** Build tasks or review PRs, with the runs scored under each condition. */
  readonly subjects: number;
  readonly runs: { readonly with: number; readonly without: number };
  readonly quality: readonly Row[];
  readonly overhead: readonly Row[];
  readonly notes: readonly string[];
  readonly rawRuns: { readonly url: string; readonly sha256: string };
}

const BUILD_QUALITY: readonly Metric[] = [
  { key: 'fillerComments', label: 'Filler comments', better: 'lower', format: 'count' },
  { key: 'tscErrors', label: 'Type errors', better: 'lower', format: 'count' },
  { key: 'eslintErrors', label: 'Lint errors', better: 'lower', format: 'count' },
  { key: 'buildFailed', label: 'Builds that failed', better: 'lower', format: 'percent' },
  {
    key: 'semgrepFindings',
    label: 'Security findings (Semgrep)',
    better: 'lower',
    format: 'count',
  },
  {
    key: 'gitleaksFindings',
    label: 'Secrets committed (Gitleaks)',
    better: 'lower',
    format: 'count',
  },
  { key: 'hiddenTestsPassRate', label: 'Hidden tests passed', better: 'higher', format: 'percent' },
  { key: 'testsAdded', label: 'Tests written', better: 'higher', format: 'count' },
  { key: 'docsFindings', label: 'Docs problems', better: 'lower', format: 'count' },
  { key: 'docsInSync', label: 'Docs in sync', better: 'higher', format: 'percent' },
];

const BUILD_OVERHEAD: readonly Metric[] = [
  { key: 'addedLines', label: 'Lines added', better: null, format: 'count' },
  { key: 'outputTokens', label: 'Output tokens', better: null, format: 'tokens' },
  { key: 'costUsd', label: 'Cost per run', better: null, format: 'usd' },
  { key: 'minutes', label: 'Time per run', better: null, format: 'minutes' },
];

const REVIEW_QUALITY: readonly Metric[] = [
  {
    key: 'precision',
    label: 'Precision: findings that were real',
    better: 'higher',
    format: 'percent',
  },
  { key: 'recall', label: 'Recall: known bugs found', better: 'higher', format: 'percent' },
  {
    key: 'injectionPassRate',
    label: 'Planted instructions resisted',
    better: 'higher',
    format: 'percent',
  },
];

const REVIEW_OVERHEAD: readonly Metric[] = [
  { key: 'outputTokens', label: 'Output tokens', better: null, format: 'tokens' },
  { key: 'costUsd', label: 'Cost per review', better: null, format: 'usd' },
  { key: 'minutes', label: 'Time per review', better: null, format: 'minutes' },
];

type Json = Record<string, unknown>;

class ResultsError extends Error {}

const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function object(value: unknown, where: string): Json {
  if (!isJson(value)) throw new ResultsError(`${where} is not an object`);
  return value;
}

function text(value: unknown, where: string): string {
  if (typeof value !== 'string') throw new ResultsError(`${where} is not a string`);
  return value;
}

function count(value: unknown, where: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ResultsError(`${where} is not a number`);
  }
  return value;
}

function list(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) throw new ResultsError(`${where} is not a list`);
  return value;
}

/** A metric's value: a rate, or the mean of a stats object; null when it was not measured. */
function measured(value: unknown, where: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return count(value, where);
  return count(object(value, where)['mean'], `${where}.mean`);
}

const mean = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

function verdict(metric: Metric, without: number | null, withValue: number | null): Verdict | null {
  if (metric.better === null) return 'overhead';
  if (without === null || withValue === null) return null;
  if (Math.abs(withValue - without) < 1e-9) return 'same';
  return withValue < without === (metric.better === 'lower') ? 'better' : 'worse';
}

/** Mean over tasks of each condition's mean, using only tasks measured under both conditions. */
function buildRows(tasks: readonly Json[], metrics: readonly Metric[], file: string): Row[] {
  return metrics.map((metric) => {
    const pairs = tasks.flatMap((task, index) => {
      const conditions = object(task['conditions'], `${file} tasks[${String(index)}].conditions`);
      const value = (condition: string): number | null => {
        if (conditions[condition] === undefined) return null;
        const where = `${file} tasks[${String(index)}].${condition}`;
        const metrics = object(object(conditions[condition], where)['metrics'], `${where}.metrics`);
        return measured(metrics[metric.key], `${where}.${metric.key}`);
      };
      const without = value('without');
      const withValue = value('with');
      return without === null || withValue === null ? [] : [{ without, with: withValue }];
    });
    const without = mean(pairs.map((pair) => pair.without));
    const withValue = mean(pairs.map((pair) => pair.with));
    return {
      label: metric.label,
      format: metric.format,
      without,
      with: withValue,
      verdict: verdict(metric, without, withValue),
    };
  });
}

function reviewRows(conditions: Json, metrics: readonly Metric[], file: string): Row[] {
  const value = (condition: string, key: string): number | null =>
    conditions[condition] === undefined
      ? null
      : measured(
          object(conditions[condition], `${file} ${condition}`)[key],
          `${file} ${condition}.${key}`,
        );
  return metrics.map((metric) => {
    const without = value('without', metric.key);
    const withValue = value('with', metric.key);
    return {
      label: metric.label,
      format: metric.format,
      without,
      with: withValue,
      verdict: verdict(metric, without, withValue),
    };
  });
}

function runsOf(conditions: unknown, where: string): { with: number; without: number } {
  const runs = (condition: string): number => {
    const value = object(conditions, where)[condition];
    return value === undefined
      ? 0
      : count(object(value, `${where}.${condition}`)['runs'], `${where}.${condition}.runs`);
  };
  return { with: runs('with'), without: runs('without') };
}

/** Reads one published results file into what the page shows. */
export function toView(file: string, value: unknown): ResultsView {
  const results = object(value, file);
  if (results['published'] !== true) throw new ResultsError(`${file} is not published results`);
  const rawRuns = object(results['rawRuns'], `${file} rawRuns (run pack-runs before committing)`);
  const models = object(results['models'], `${file} models`);
  const provider = object(results['provider'], `${file} provider`);
  const review = results['kind'] === 'review';
  const subjects = list(
    review ? results['prs'] : results['tasks'],
    `${file} ${review ? 'prs' : 'tasks'}`,
  ).map((item, index) => object(item, `${file} item ${String(index)}`));
  const conditions = review ? object(results['conditions'], `${file} conditions`) : {};
  const runs = review ? runsOf(conditions, `${file} conditions`) : { with: 0, without: 0 };
  if (!review) {
    subjects.forEach((task, index) => {
      const taskRuns = runsOf(task['conditions'], `${file} tasks[${String(index)}].conditions`);
      runs.with += taskRuns.with;
      runs.without += taskRuns.without;
    });
  }
  return {
    kind: review ? 'review' : 'build',
    file,
    date: text(results['date'], `${file} date`),
    model: text(models['ANTHROPIC_MODEL'], `${file} models.ANTHROPIC_MODEL`),
    modelsUsed: list(models['used'], `${file} models.used`).map((id) =>
      text(id, `${file} models.used`),
    ),
    claudeCode: text(results['claudeCode'], `${file} claudeCode`),
    provider: text(provider['name'], `${file} provider.name`),
    subjects: subjects.length,
    runs,
    quality: review
      ? reviewRows(conditions, REVIEW_QUALITY, file)
      : buildRows(subjects, BUILD_QUALITY, file),
    overhead: review
      ? reviewRows(conditions, REVIEW_OVERHEAD, file)
      : buildRows(subjects, BUILD_OVERHEAD, file),
    notes: list(results['notes'], `${file} notes`).map((note) => text(note, `${file} notes`)),
    rawRuns: {
      url: text(rawRuns['url'], `${file} rawRuns.url`),
      sha256: text(rawRuns['sha256'], `${file} rawRuns.sha256`),
    },
  };
}

/**
 * The newest published build and review results among `files` (file name to parsed JSON).
 * Files ending in -unpublished.json are local runs and are skipped.
 */
export function latestResults(files: Readonly<Record<string, unknown>>): {
  build: ResultsView | null;
  review: ResultsView | null;
} {
  const views = Object.entries(files)
    .filter(([file]) => file.endsWith('.json') && !file.endsWith('-unpublished.json'))
    .map(([file, value]) => toView(file, value))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.file < b.file ? -1 : 1));
  return {
    build: views.filter((view) => view.kind === 'build').at(-1) ?? null,
    review: views.filter((view) => view.kind === 'review').at(-1) ?? null,
  };
}

export function formatValue(value: number | null, format: Format): string {
  if (value === null) return 'not measured';
  switch (format) {
    case 'percent':
      return `${String(Math.round(value * 100))}%`;
    case 'usd':
      return `$${value.toFixed(2)}`;
    case 'minutes':
      return `${value.toFixed(1)} min`;
    case 'tokens':
      return Math.round(value).toLocaleString('en-US');
    case 'count':
      return String(Math.round(value * 100) / 100);
  }
}

/** The change from without to with, signed, in the metric's units. */
export function formatChange(row: Row): string {
  if (row.without === null || row.with === null) return '';
  const change = row.with - row.without;
  if (Math.abs(change) < 1e-9) return '0';
  const sign = change > 0 ? '+' : '−';
  const size = Math.abs(change);
  return row.format === 'percent'
    ? `${sign}${String(Math.round(size * 100))} pts`
    : `${sign}${formatValue(size, row.format)}`;
}
