import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRuleSections, splitInlineCode } from '../src/lib/rules';

const SKILL = new URL('../../plugin/skills/oldman-rules/SKILL.md', import.meta.url);

describe('parseRuleSections', () => {
  it('reads every numbered section of the core rules skill, each with at least two rules', () => {
    const markdown = readFileSync(SKILL, 'utf8');
    const headings = markdown.match(/^## \d+\. .+$/gm) ?? [];
    const sections = parseRuleSections(markdown);
    expect(headings.length).toBeGreaterThan(0);
    expect(sections.map((section) => section.title)).toEqual(
      headings.map((heading) => heading.replace(/^## \d+\. /, '')),
    );
    for (const section of sections) expect(section.rules.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps top-level bullets only, and ends a section at the next heading', () => {
    const markdown = [
      '# Title',
      '- not in a section',
      '## 1. First',
      'Intro text.',
      '- one',
      '  - nested, skipped',
      '- two `code`',
      '```ts',
      'const x = 1;',
      '```',
      '## Notes',
      '- after an unnumbered heading',
      '## 2. Second',
      '- three',
    ].join('\r\n');
    expect(parseRuleSections(markdown)).toEqual([
      { title: 'First', rules: ['one', 'two `code`'] },
      { title: 'Second', rules: ['three'] },
    ]);
  });

  it('returns nothing for text without numbered sections', () => {
    expect(parseRuleSections('# Rules\n\n- a\n- b\n')).toEqual([]);
  });
});

describe('splitInlineCode', () => {
  it('splits code spans from text', () => {
    expect(splitInlineCode('No `any`, no `!` here')).toEqual([
      { text: 'No ', code: false },
      { text: 'any', code: true },
      { text: ', no ', code: false },
      { text: '!', code: true },
      { text: ' here', code: false },
    ]);
  });

  it('handles text that starts with code or has none', () => {
    expect(splitInlineCode('`TODO` only')).toEqual([
      { text: 'TODO', code: true },
      { text: ' only', code: false },
    ]);
    expect(splitInlineCode('plain')).toEqual([{ text: 'plain', code: false }]);
  });
});
