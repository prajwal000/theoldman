import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INSTALL_COMMANDS } from '../src/lib/install';
import { parseRuleIds, parseRuleSections, parseSkill } from '../src/lib/rules';

const siteRoot = fileURLToPath(new URL('..', import.meta.url));
const fixtureResults = fileURLToPath(new URL('fixtures/results', import.meta.url));
const repoFile = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

// The real production build, in a separate process and a temporary folder, so the test checks
// what would be deployed and leaves site/dist alone. The folder is inside the package: on Windows
// an output folder on another drive than the source makes Astro's build fail. The results page
// is built from fixture results, since none may be published yet.
let outDir = '';
let html = '';
let rulesHtml = '';
let resultsHtml = '';
let css = '';
let files: string[] = [];

/** A page's text without tags, with runs of whitespace collapsed. */
const pageText = (page: string): string =>
  page
    .replace(/<\/?(?:a|code|em|span|strong)\b[^>]*>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

const THEME_KEY = 'theoldman-theme';

/** Splits CSS into what is inside `@media (prefers-reduced-motion: no-preference)` and the rest. */
function splitByMotionQuery(text: string): { inside: string; outside: string } {
  const opener = /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{/g;
  let inside = '';
  let outside = '';
  let position = 0;
  for (const match of text.matchAll(opener)) {
    if (match.index < position) continue;
    outside += text.slice(position, match.index);
    let depth = 1;
    let end = match.index + match[0].length;
    while (end < text.length && depth > 0) {
      if (text[end] === '{') depth += 1;
      if (text[end] === '}') depth -= 1;
      end += 1;
    }
    inside += text.slice(match.index + match[0].length, end - 1);
    position = end;
  }
  return { inside, outside: outside + text.slice(position) };
}

beforeAll(() => {
  const cache = join(siteRoot, 'node_modules', '.cache');
  mkdirSync(cache, { recursive: true });
  outDir = mkdtempSync(join(cache, 'site-test-'));
  try {
    execFileSync(
      process.execPath,
      [join(siteRoot, 'node_modules/astro/bin/astro.mjs'), 'build', '--outDir', outDir],
      {
        cwd: siteRoot,
        stdio: 'pipe',
        env: {
          ...process.env,
          ASTRO_TELEMETRY_DISABLED: '1',
          THEOLDMAN_RESULTS_DIR: fixtureResults,
        },
      },
    );
  } catch (error) {
    const output = error as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(
      `astro build failed:\n${String(output.stdout ?? '')}\n${String(output.stderr ?? '')}`,
      { cause: error },
    );
  }
  files = readdirSync(outDir, { recursive: true, encoding: 'utf8' }).map((file) =>
    file.replaceAll('\\', '/'),
  );
  html = readFileSync(join(outDir, 'index.html'), 'utf8');
  rulesHtml = readFileSync(join(outDir, 'rules', 'index.html'), 'utf8');
  resultsHtml = readFileSync(join(outDir, 'results', 'index.html'), 'utf8');
  const inlineStyles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  const styleFiles = files
    .filter((name) => name.endsWith('.css'))
    .map((name) => readFileSync(join(outDir, name), 'utf8'));
  css = [...inlineStyles, ...styleFiles].join('\n');
}, 120_000);

afterAll(() => {
  if (outDir !== '') rmSync(outDir, { recursive: true, force: true });
});

describe('home page', () => {
  it('shows the two install commands from the README, with a copy button', () => {
    const readmeInstall = /## Install\n[\s\S]*?```text\n([\s\S]*?)```/.exec(
      repoFile('README.md'),
    )?.[1];
    expect(readmeInstall?.split('\n').slice(0, 2)).toEqual([...INSTALL_COMMANDS]);
    expect(html).toContain(`<code id="install-commands">${INSTALL_COMMANDS.join('\n')}</code>`);
    expect(html).toMatch(/<button type="button" class="copy" data-copy-target="install-commands"/);
    expect(html).toContain('navigator.clipboard.writeText');
  });

  it('summarises every group of the core rules skill', () => {
    const sections = parseRuleSections(repoFile('plugin/skills/oldman-rules/SKILL.md'));
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      expect(html).toContain(`<h3>${section.title}</h3>`);
    }
    expect(html).toContain('<h2 id="rules-title">Rules</h2>');
  });

  it('has a security section', () => {
    expect(html).toContain('<h2 id="security-title">Security</h2>');
    expect(html).toContain('make no network calls');
  });

  it('keeps the spaces around inline code that a line break in the source can drop', () => {
    for (const page of [html, rulesHtml, resultsHtml]) {
      expect(page).not.toMatch(/[\w,;]<code>/);
      expect(page).not.toMatch(/<\/code>\w/);
    }
  });

  it('shows the before and after example, how it works, and the guard demo', () => {
    expect(html).toContain('<h2 id="diff-title">Before and after</h2>');
    expect(html).toContain('<h2 id="how-title">How it works</h2>');
    expect(html).toMatch(/<ol class="flow"[^>]*>(?:\s*<li[\s\S]*?<\/li>){6}\s*<\/ol>/);
    expect(html).toContain('<figure class="terminal"');
  });

  it('fits phone screens', () => {
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    // Long commands and code lines scroll inside their box instead of widening the page.
    expect(css).toMatch(/\.install pre\{[^}]*overflow-x:auto/);
    expect(css).toMatch(/\.code\{[^}]*overflow-x:auto/);
  });

  it('applies a saved theme before the styles load, and has a toggle', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    const themeScript = head.indexOf(`localStorage.getItem('${THEME_KEY}')`);
    expect(themeScript).toBeGreaterThan(-1);
    expect(themeScript).toBeLessThan(head.indexOf('<link rel="stylesheet"'));
    expect(html).toMatch(/<button type="button" class="theme-toggle" data-theme-toggle/);
    expect(css).toMatch(/:root\[data-theme=(["']?)dark\1\]\{color-scheme:dark\}/);
    expect(css).toMatch(/:root\[data-theme=(["']?)light\1\]\{color-scheme:light\}/);
  });

  it('moves only for readers who have not asked for less motion, and hides nothing without JS', () => {
    const { inside, outside } = splitByMotionQuery(css);
    expect(inside).toMatch(/animation:/);
    expect(outside).not.toMatch(/(?:^|[;{])\s*(?:animation|transition)(?:-[a-z]+)?\s*:/);
    expect(outside).not.toMatch(/@keyframes|opacity:0(?:[;}]|$)/);
    // Inside the query, an element is hidden only while the reveal script marks it pending.
    const hidden = [...inside.matchAll(/([^{};]+)\{[^{}]*opacity:0(?:[;}])/g)]
      .map(([, selector = '']) => selector.trim())
      .filter((selector) => !/^(?:from|0%)$/.test(selector));
    expect(hidden.length).toBeGreaterThan(0);
    for (const selector of hidden) expect(selector).toContain('.pending');
  });

  it('shows the brand logo in the header and footer, drawn in the theme colour', () => {
    const header = /<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? '';
    const footer = /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? '';
    expect(header).toMatch(
      /<svg class="logo lockup[^"]*" role="img" aria-label="theoldman\.dev home"/,
    );
    expect(footer).toMatch(/<svg class="logo lockup[^"]*" role="img" aria-label="theoldman\.dev"/);
    // A fixed colour inside an inline logo or icon would vanish against one of the two themes.
    for (const [svg] of [html, rulesHtml, resultsHtml].join('').matchAll(/<svg[\s\S]*?<\/svg>/g)) {
      expect(svg).not.toMatch(/(?:fill|stroke)="#/);
    }
  });

  it('uses only greys, the brand colours', () => {
    // #rgb and #rgba are short for #rrggbb and #rrggbbaa; the alpha does not change the hue.
    const channels = (hex: string): string[] => {
      const full = hex.length <= 4 ? hex.replace(/./g, '$&$&') : hex;
      return [full.slice(0, 2), full.slice(2, 4), full.slice(4, 6)];
    };
    const colours = [...css.matchAll(/#([0-9a-f]{3,8})\b/gi)].map(([, hex = '']) => hex);
    expect(colours.length).toBeGreaterThan(0);
    for (const hex of colours) expect(new Set(channels(hex.toLowerCase())).size, `#${hex}`).toBe(1);
    for (const [colour, r, g, b] of css.matchAll(/rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/g)) {
      expect(r === g && g === b, colour).toBe(true);
    }
  });

  it('loads nothing from other sites and keeps no cookies or tracking', () => {
    const external =
      /<(?:script|link|img|iframe|source|video|audio)\b[^>]*\b(?:src|href)="(?:https?:)?\/\//;
    // The minifier may quote the key with backticks.
    const themeOnly = new RegExp(
      `^localStorage\\.(?:getItem|setItem)\\(\\s*(["'\`])${THEME_KEY}\\1`,
    );
    for (const file of files.filter((name) => /\.(?:html|js|css)$/.test(name))) {
      const text = readFileSync(join(outDir, file), 'utf8');
      expect(text, file).not.toMatch(external);
      expect(text, file).not.toMatch(/@import\s+url\(|url\((?:["']?)(?:https?:)?\/\//);
      expect(text, file).not.toMatch(/document\.cookie|sessionStorage|sendBeacon|fetch\(/);
      // Local storage holds the theme choice and nothing else.
      for (const use of text.matchAll(/localStorage/g)) {
        expect(text.slice(use.index), file).toMatch(themeOnly);
      }
    }
    expect(files).toContain('favicon.svg');
  });
});

describe('rules page', () => {
  const text = (): string => pageText(rulesHtml);

  it('shows every core rule and every topic skill rule, from the skill files', () => {
    const topics = ['oldman-security', 'oldman-database', 'oldman-testing', 'oldman-docs'];
    for (const name of ['oldman-rules', ...topics, 'oldman-git']) {
      const skill = parseSkill(repoFile(`plugin/skills/${name}/SKILL.md`));
      expect(skill.sections.length, name).toBeGreaterThan(0);
      // The core skill's own title is shown as "Core rules".
      if (name !== 'oldman-rules') expect(rulesHtml).toContain(`<h3>${skill.title}</h3>`);
      for (const section of skill.sections) {
        for (const block of section.blocks) {
          const lines = block.kind === 'list' ? block.items : [block.text];
          for (const line of lines) expect(text(), name).toContain(line.replaceAll('`', ''));
        }
      }
    }
  });

  it('lists every rule ID with its action, each with an anchor to link to', () => {
    const { actions, groups } = parseRuleIds(repoFile('plugin/skills/oldman-rules/rule-ids.md'));
    expect(actions.map((action) => action.name)).toEqual(['Block', 'Fix', 'Warn', 'Note']);
    const rules = groups.flatMap((group) => group.rules);
    expect(rules).toHaveLength(24);
    for (const rule of rules) {
      expect(rulesHtml).toMatch(
        new RegExp(`<tr id="${rule.id}">\\s*<th scope="row"><code>${rule.id}</code>`),
      );
      expect(text()).toContain(`${rule.id} ${rule.action} ${rule.catches.replaceAll('`', '')}`);
    }
  });

  it('marks itself as the current page in the header', () => {
    expect(rulesHtml).toContain('<a href="/rules" aria-current="page">Rules</a>');
  });
});

describe('results page', () => {
  const text = (): string => pageText(resultsHtml);

  it('shows the newest published build and review results, never unpublished ones', () => {
    expect(text()).toContain('Building features');
    expect(text()).toContain('Date 2026-11-29');
    expect(text()).toContain('Reviewing pull requests');
    expect(text()).toContain('Date 2026-12-02');
    expect(text()).not.toContain('2026-11-28');
    expect(text()).not.toContain('2026-12-03');
    expect(text()).not.toContain('must not appear');
  });

  it('names the model, the Claude Code version and the runs', () => {
    expect(text()).toContain('Model claude-sonnet-5-5');
    expect(text()).toContain('Claude Code 2.1.332');
    expect(text()).toContain('7 tasks, 5 with and 7 without');
    expect(text()).toContain('3 pull requests, 3 with and 3 without');
  });

  it('lists regressions first, and marks them in the metrics table', () => {
    expect(text()).toContain('Regressions Lint errors: 0 without, 0.2 with.');
    expect(text()).toContain('Lint errors 0 0.2 +0.2 Worse');
    expect(text()).toContain('Docs in sync 20% 60% +40 pts Better');
    expect(text()).toContain('No quality metric got worse with theoldman in these runs.');
    expect(text()).toContain('Cost per run $0.10 $0.23 +$0.13');
  });

  it('links each results file to its raw runs on the release', () => {
    for (const name of ['2026-11-29-sonnet-5-5.json', '2026-12-02-sonnet-5-5-review.json']) {
      const fixture = readFileSync(join(fixtureResults, name), 'utf8');
      const url = /"url": "([^"]+)"/.exec(fixture)?.[1];
      const sha256 = /"sha256": "([0-9a-f]{64})"/.exec(fixture)?.[1];
      expect(url).toMatch(/^https:\/\/github\.com\/.+\/releases\/download\//);
      expect(resultsHtml).toContain(`href="${url ?? ''}"`);
      expect(resultsHtml).toContain(sha256);
    }
  });
});
