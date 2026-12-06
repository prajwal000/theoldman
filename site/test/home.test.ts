import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INSTALL_COMMANDS } from '../src/lib/install';
import { parseRuleSections } from '../src/lib/rules';

const siteRoot = fileURLToPath(new URL('..', import.meta.url));
const repoFile = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

// The real production build, in a separate process and a temporary folder, so the test checks
// what would be deployed and leaves site/dist alone. The folder is inside the package: on Windows
// an output folder on another drive than the source makes Astro's build fail.
let outDir = '';
let html = '';
let css = '';
let files: string[] = [];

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
      { cwd: siteRoot, stdio: 'pipe', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } },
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
    expect(html).not.toMatch(/[\w,;]<code>/);
    expect(html).not.toMatch(/<\/code>\w/);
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
    for (const [svg] of html.matchAll(/<svg[\s\S]*?<\/svg>/g)) {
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
