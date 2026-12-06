import { describe, expect, it } from 'vitest';
import { formatChange, formatValue, latestResults, toView } from '../src/lib/results';

const stats = (mean: number): { n: number; mean: number; sd: null; min: number; max: number } => ({
  n: 1,
  mean,
  sd: null,
  min: mean,
  max: mean,
});

/** A build results file where each task gives each metric the listed mean per condition. */
function build(
  date: string,
  tasks: Record<string, number | null>[][],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const condition = (metrics: Record<string, number | null>): Record<string, unknown> => ({
    runs: 1,
    failed: 0,
    runFolders: ['f'],
    metrics: Object.fromEntries(
      Object.entries(metrics).map(([key, value]) => [key, value === null ? null : stats(value)]),
    ),
  });
  return {
    date,
    published: true,
    models: { ANTHROPIC_MODEL: 'claude-sonnet-5-5', used: ['claude-sonnet-5-5'] },
    provider: { name: 'anthropic' },
    claudeCode: '2.1.332',
    notes: [],
    rawRuns: { url: 'https://github.com/o/r/releases/download/v1/x.zip', sha256: 'a'.repeat(64) },
    tasks: tasks.map(([without, withMetrics], index) => ({
      id: `t${String(index)}`,
      title: 'Task',
      conditions: {
        ...(without === undefined ? {} : { without: condition(without) }),
        ...(withMetrics === undefined ? {} : { with: condition(withMetrics) }),
      },
    })),
    ...extra,
  };
}

const row = (view: ReturnType<typeof toView>, label: string) =>
  [...view.quality, ...view.overhead].find((item) => item.label === label);

describe('toView', () => {
  it('judges each quality metric by the direction that is better', () => {
    const view = toView(
      'b.json',
      build('2026-12-01', [
        [
          { fillerComments: 4, hiddenTestsPassRate: 0.5, eslintErrors: 0, costUsd: 0.1 },
          { fillerComments: 1, hiddenTestsPassRate: 0.4, eslintErrors: 0, costUsd: 0.3 },
        ],
      ]),
    );
    expect(row(view, 'Filler comments')).toMatchObject({ without: 4, with: 1, verdict: 'better' });
    expect(row(view, 'Hidden tests passed')).toMatchObject({ verdict: 'worse' });
    expect(row(view, 'Lint errors')).toMatchObject({ verdict: 'same' });
    expect(row(view, 'Cost per run')).toMatchObject({
      without: 0.1,
      with: 0.3,
      verdict: 'overhead',
    });
    expect(row(view, 'Type errors')).toMatchObject({ without: null, with: null, verdict: null });
  });

  it('averages only tasks measured under both conditions', () => {
    const view = toView(
      'b.json',
      build('2026-12-01', [
        [{ fillerComments: 2 }, { fillerComments: 0 }],
        [{ fillerComments: 6 }, { fillerComments: 2 }],
        [{ fillerComments: 50 }],
      ]),
    );
    expect(row(view, 'Filler comments')).toMatchObject({ without: 4, with: 1 });
    expect(view.runs).toEqual({ with: 2, without: 3 });
  });

  it('refuses published results without a raw-runs link, and unpublished results', () => {
    const withoutRawRuns = build('2026-12-01', [[{}, {}]]);
    delete withoutRawRuns['rawRuns'];
    expect(() => toView('b.json', withoutRawRuns)).toThrow('rawRuns');
    expect(() => toView('b.json', build('2026-12-01', [[{}, {}]], { published: false }))).toThrow(
      'not published',
    );
  });

  it('fails on a field the page needs that is missing or of the wrong type', () => {
    expect(() => toView('b.json', build('2026-12-01', [[{}, {}]], { claudeCode: 2 }))).toThrow(
      'b.json claudeCode is not a string',
    );
  });
});

describe('latestResults', () => {
  it('picks the newest published file of each kind and skips local runs', () => {
    const review = {
      ...build('2026-11-01', []),
      kind: 'review',
      prs: [],
      conditions: { with: { runs: 2, precision: 0.5 }, without: { runs: 2, precision: 0.25 } },
    };
    const latest = latestResults({
      '2026-11-30-sonnet-5-5.json': build('2026-11-30', [[{}, {}]]),
      '2026-12-01-sonnet-5-5.json': build('2026-12-01', [[{}, {}]]),
      '2026-12-09-sonnet-5-5-unpublished.json': { not: 'read' },
      '2026-11-01-sonnet-5-5-review.json': review,
    });
    expect(latest.build?.date).toBe('2026-12-01');
    expect(latest.review?.runs).toEqual({ with: 2, without: 2 });
    expect(latest.review?.quality[0]).toMatchObject({
      without: 0.25,
      with: 0.5,
      verdict: 'better',
    });
  });

  it('gives nothing when no results are published', () => {
    expect(latestResults({})).toEqual({ build: null, review: null });
  });
});

describe('formatting', () => {
  it('shows each unit plainly, and changes with their sign', () => {
    expect(formatValue(0.956, 'percent')).toBe('96%');
    expect(formatValue(0.1234, 'usd')).toBe('$0.12');
    expect(formatValue(12345.6, 'tokens')).toBe('12,346');
    expect(formatValue(null, 'count')).toBe('not measured');
    const base = { label: 'x', verdict: null } as const;
    expect(formatChange({ ...base, format: 'percent', without: 0.2, with: 0.6 })).toBe('+40 pts');
    expect(formatChange({ ...base, format: 'count', without: 1, with: 0.4 })).toBe('−0.6');
    expect(formatChange({ ...base, format: 'count', without: 1, with: 1 })).toBe('0');
  });
});
