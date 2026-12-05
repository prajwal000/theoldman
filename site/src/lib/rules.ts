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

/** Splits Markdown inline code from plain text, so the page renders it without raw HTML. */
export function splitInlineCode(text: string): TextPart[] {
  return text
    .split('`')
    .map((part, index) => ({ text: part, code: index % 2 === 1 }))
    .filter((part) => part.text !== '');
}
