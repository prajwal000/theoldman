import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INSTALL_COMMANDS } from '../src/lib/install';
import { parseRuleSections } from '../src/lib/rules';

const siteRoot = fileURLToPath(new URL('..', import.meta.url));
const repoFile = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

// The real production build, in a separate process and a temporary folder, so the test checks
// what would be deployed and leaves site/dist alone.
let outDir = '';
let html = '';
let files: string[] = [];

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'theoldman-site-'));
  execFileSync(
    process.execPath,
    [join(siteRoot, 'node_modules/astro/bin/astro.mjs'), 'build', '--outDir', outDir],
    { cwd: siteRoot, stdio: 'pipe', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } },
  );
  files = readdirSync(outDir, { recursive: true, encoding: 'utf8' }).map((file) =>
    file.replaceAll('\\', '/'),
  );
  html = readFileSync(join(outDir, 'index.html'), 'utf8');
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

  it('fits phone screens', () => {
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    // Long commands scroll inside their box instead of widening the page.
    expect(html).toMatch(/\.install pre\{[^}]*overflow-x:auto/);
  });

  it('loads nothing from other sites and keeps no cookies or tracking', () => {
    const external =
      /<(?:script|link|img|iframe|source|video|audio)\b[^>]*\b(?:src|href)="(?:https?:)?\/\//;
    for (const file of files.filter((name) => /\.(?:html|js|css)$/.test(name))) {
      const text = readFileSync(join(outDir, file), 'utf8');
      expect(text, file).not.toMatch(external);
      expect(text, file).not.toMatch(/@import\s+url\(|url\((?:["']?)(?:https?:)?\/\//);
      expect(text, file).not.toMatch(
        /document\.cookie|localStorage|sessionStorage|sendBeacon|fetch\(/,
      );
    }
    expect(files).toContain('favicon.svg');
  });
});
