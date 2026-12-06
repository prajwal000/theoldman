export interface RuleSection {
  title: string;
  rules: string[];
}

export interface TextPart {
  text: string;
  code: boolean;
}

/** The numbered `## N. Title` sections of a rules skill, each with its top-level bullets. */
export function parseRuleSections(markdown: string): RuleSection[] {
  const sections: RuleSection[] = [];
  let current: RuleSection | undefined;
  for (const line of markdown.replaceAll('\r\n', '\n').split('\n')) {
    const heading = /^## \d+\. (.+)$/.exec(line);
    if (heading?.[1] !== undefined) {
      current = { title: heading[1].trim(), rules: [] };
      sections.push(current);
    } else if (line.startsWith('#')) {
      current = undefined;
    } else if (current !== undefined && line.startsWith('- ')) {
      current.rules.push(line.slice(2).trim());
    }
  }
  return sections;
}

export type Block =
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'list'; readonly items: readonly string[] };

export interface SkillSection {
  readonly title: string;
  readonly blocks: readonly Block[];
}

export interface Skill {
  readonly name: string;
  readonly description: string;
  readonly title: string;
  readonly intro: readonly string[];
  readonly sections: readonly SkillSection[];
}

/**
 * A skill file's frontmatter, title, intro and `##` sections as paragraphs and bullet lists.
 * Code blocks and the Example section are left out: the page states the rules, and the examples
 * read best in the skill file itself.
 */
export function parseSkill(markdown: string): Skill {
  const text = markdown.replaceAll('\r\n', '\n');
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
  const field = (name: string): string =>
    new RegExp(`^${name}:\\s*(.*)$`, 'm').exec(front?.[1] ?? '')?.[1]?.trim() ?? '';
  let title = '';
  const intro: string[] = [];
  const sections: { title: string; blocks: Block[] }[] = [];
  let section: { title: string; blocks: Block[] } | undefined;
  let skipping = false;
  let fenced = false;
  let paragraph: string[] = [];
  let items: string[] = [];

  const flush = (): void => {
    const target = section?.blocks;
    if (paragraph.length > 0) {
      const joined = paragraph.join(' ');
      if (target === undefined) intro.push(joined);
      else target.push({ kind: 'paragraph', text: joined });
    }
    if (items.length > 0) target?.push({ kind: 'list', items });
    paragraph = [];
    items = [];
  };

  for (const line of text.slice(front?.[0].length ?? 0).split('\n')) {
    if (line.startsWith('```')) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    if (heading !== null) {
      flush();
      const [, level = '', name = ''] = heading;
      if (level === '#') title = name.trim();
      if (level === '##') {
        skipping = name.trim() === 'Example';
        section = skipping
          ? undefined
          : { title: name.replace(/^\d+\.\s*/, '').trim(), blocks: [] };
        if (section !== undefined) sections.push(section);
      }
      continue;
    }
    if (skipping) continue;
    if (line.startsWith('- ')) {
      if (paragraph.length > 0) flush();
      items.push(line.slice(2).trim());
    } else if (line.trim() === '') {
      flush();
    } else {
      if (items.length > 0) flush();
      paragraph.push(line.trim());
    }
  }
  flush();
  return { name: field('name'), description: field('description'), title, intro, sections };
}

export interface RuleId {
  readonly id: string;
  readonly action: string;
  readonly catches: string;
}

export interface RuleIdGroup {
  readonly title: string;
  readonly when: string;
  readonly rules: readonly RuleId[];
}

export interface RuleCatalogue {
  /** What each action means, as `- **Action**: meaning` bullets above the first group. */
  readonly actions: readonly { readonly name: string; readonly meaning: string }[];
  readonly groups: readonly RuleIdGroup[];
}

/** The rule ID catalogue: the actions, then each group's heading, when it runs, and its rows. */
export function parseRuleIds(markdown: string): RuleCatalogue {
  const actions: { name: string; meaning: string }[] = [];
  const groups: { title: string; when: string; rules: RuleId[] }[] = [];
  for (const line of markdown.replaceAll('\r\n', '\n').split('\n')) {
    const group = groups.at(-1);
    const heading = /^## (.+)$/.exec(line);
    const action = /^- \*\*(\w+)\*\*: (.+)$/.exec(line);
    const row = /^\| (OLDMAN-[A-Z]\d{2}) +\| (\w+) +\| (.+?) +\|$/.exec(line);
    if (heading?.[1] !== undefined) groups.push({ title: heading[1].trim(), when: '', rules: [] });
    else if (action !== null && group === undefined) {
      actions.push({ name: action[1] ?? '', meaning: action[2] ?? '' });
    } else if (row !== null && group !== undefined) {
      group.rules.push({ id: row[1] ?? '', action: row[2] ?? '', catches: row[3] ?? '' });
    } else if (group !== undefined && group.when === '' && /^[A-Z]/.test(line)) {
      group.when = line.trim();
    }
  }
  return { actions, groups };
}

/** Splits Markdown inline code from plain text, so the page renders it without raw HTML. */
export function splitInlineCode(text: string): TextPart[] {
  return text
    .split('`')
    .map((part, index) => ({ text: part, code: index % 2 === 1 }))
    .filter((part) => part.text !== '');
}
