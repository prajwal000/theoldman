// Sets a project up for /theoldman:init, which runs it as a pre-executed command
// (`oldman-init.mjs <project dir>`): writes .theoldman.json with the stack detected from
// package.json unless one exists, and adds a short theoldman section to CLAUDE.md once. When the
// user then asks for the PR review workflow, the skill runs
// `oldman-init.mjs --workflow anthropic|bedrock <project dir>`, which writes
// .github/workflows/theoldman-review.yml from the matching template in action/. It never
// overwrites a file, and never writes through a symbolic link, which a cloned repo could point
// anywhere. It does not touch .gitignore: .theoldman/ ignores itself.

import { appendFileSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import anthropicWorkflow from '../../../../action/theoldman-review.yml';
import bedrockWorkflow from '../../../../action/theoldman-review-bedrock.yml';
import { CONFIG_FILE } from '../lib/config.js';
import { failOpen, runHook, say } from '../lib/output.js';
import { detectStack } from '../lib/stack.js';

const HEADING = '## theoldman';
const SECTION = [
  HEADING,
  '',
  'This project uses the theoldman plugin. Its rules are in the plugin skills, and `.theoldman.json` holds the settings.',
  '',
  '- Guards block force-pushes to main, `--no-verify`, deletes outside the project, destructive commands on non-local databases, writes to `.env` and key files, and secrets.',
  '- Edits are checked for comment and code-quality problems, and changed code is reviewed by the reviewer and verifier subagents before Claude finishes.',
  '- `/theoldman:off` pauses the checks and the review (the guards stay on); `/theoldman:on` turns them back on.',
  '',
].join('\n');

const WORKFLOW_DIRS = ['.github', 'workflows'];
const WORKFLOW = `${WORKFLOW_DIRS.join('/')}/theoldman-review.yml`;
const PROVIDERS = {
  anthropic: {
    template: anthropicWorkflow,
    next: 'Add an ANTHROPIC_API_KEY repository secret, then commit the file.',
  },
  bedrock: {
    template: bedrockWorkflow,
    next: "Add an AWS_ROLE_TO_ASSUME repository secret and set aws-region in the file, then commit it. The IAM and trust policies for the role are in theoldman's action/README.md.",
  },
} as const;

function kind(path: string): 'missing' | 'file' | 'dir' | 'link' | 'other' {
  try {
    const stats = lstatSync(path);
    if (stats.isSymbolicLink()) return 'link';
    return stats.isFile() ? 'file' : stats.isDirectory() ? 'dir' : 'other';
  } catch {
    // lstat fails only when nothing is there.
    return 'missing';
  }
}

function writeConfig(projectDir: string): string {
  const path = join(projectDir, CONFIG_FILE);
  if (kind(path) !== 'missing') return `Kept the existing ${CONFIG_FILE}.`;
  const stack = detectStack(projectDir);
  writeFileSync(path, `${JSON.stringify({ level: 'standard', stack }, null, 2)}\n`, { flag: 'wx' });
  return stack.length > 0
    ? `Wrote ${CONFIG_FILE} with the stack detected from package.json: ${stack.join(', ')}.`
    : `Wrote ${CONFIG_FILE}; no stack was detected from package.json, so "stack" is empty.`;
}

function addSection(projectDir: string): string {
  const path = join(projectDir, 'CLAUDE.md');
  const found = kind(path);
  if (found !== 'missing' && found !== 'file')
    return 'Left CLAUDE.md alone: it is not a regular file.';
  const text = found === 'file' ? readFileSync(path, 'utf8') : '';
  if (text.split(/\r?\n/).includes(HEADING)) return 'CLAUDE.md already has a theoldman section.';
  const gap = text === '' ? '' : text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
  appendFileSync(path, gap + SECTION);
  return found === 'file'
    ? 'Added a theoldman section to CLAUDE.md.'
    : 'Created CLAUDE.md with a theoldman section.';
}

function writeWorkflow(projectDir: string, provider: keyof typeof PROVIDERS): string {
  let dir = projectDir;
  for (const name of WORKFLOW_DIRS) {
    dir = join(dir, name);
    const found = kind(dir);
    if (found === 'missing') mkdirSync(dir);
    else if (found !== 'dir') return `Did not write ${WORKFLOW}: ${name} is not a regular folder.`;
  }
  const path = join(dir, 'theoldman-review.yml');
  if (kind(path) !== 'missing') return `Kept the existing ${WORKFLOW}.`;
  writeFileSync(path, PROVIDERS[provider].template, { flag: 'wx' });
  return `Wrote ${WORKFLOW}. ${PROVIDERS[provider].next}`;
}

runHook(() => {
  const args = process.argv.slice(2);
  if (args[0] === '--workflow') {
    const [, provider = '', projectDir = process.cwd()] = args;
    if (provider !== 'anthropic' && provider !== 'bedrock')
      return failOpen('usage: oldman-init.mjs --workflow anthropic|bedrock [project dir]');
    return say(writeWorkflow(projectDir, provider));
  }
  const [projectDir = process.cwd()] = args;
  return say([writeConfig(projectDir), addSection(projectDir)].join('\n'));
});
