# 0014. Site on Astro, built from repo files

Date: 2026-12-05
Status: Accepted. Raises the Node version for development only; ADR 0005 still holds for users

## Context

theoldman.dev needs a home page now, and pages generated from eval results and skill files later. It must have no backend (ADR 0004) and no tracking. Rules already live in `plugin/skills/`, and the install commands in the README. A copy on the site would drift from both.

Astro builds static HTML with no client JavaScript unless a page asks for it. Its releases since 7.4.5 need Node 22.23.4 or later, above the 22.13 that ADR 0005 sets.

## Decision

- The site is an Astro workspace package in `site/`, built to static files in `site/dist/`.
- Pages read repo files at build time. The home page's rules summary comes from the numbered sections of `plugin/skills/oldman-rules/SKILL.md`, and a test checks that its install commands match the README.
- The site sets no cookies and loads nothing from other sites. A test builds the site and fails on external scripts, styles, images or frames, and on cookie, session storage, beacon or `fetch` calls.
- The one stored value is the reader's theme choice, in `localStorage` under `theoldman-theme`. It never leaves the browser. The test allows `localStorage` only for that key. A small inline script in `<head>` applies the choice before the styles load, so the page never flashes the other theme.
- Motion runs only under `prefers-reduced-motion: no-preference`. The reveal script hides only elements below the screen at load, and only while it waits for them to scroll into view, so without JavaScript nothing is hidden.
- Scroll animations use the `motion` library: `animate` from its small `motion/mini` build, which drives the browser's own animation engine, plus `inView` and `scroll`. That is about 7 KB gzipped, against about 33 KB for its full `animate`. It is bundled into the site at build time like any other dependency, so nothing loads from another site.
- The look follows the brand kit: ink black, white and greys only, JetBrains Mono for headings, labels and code, and the system sans-serif for body text. The font is self-hosted from `@fontsource-variable/jetbrains-mono`. A test fails on any colour in the CSS that is not a grey.
- The logo SVGs are inlined with their black drawn in the current text colour, so one file serves both themes without swapping images.
- The home page examples are checked by running the committed hook bundles on them: the edit checks must report exactly the rule IDs and lines shown, and the guard must give the block reason shown.
- `pnpm test` builds the site, so developing theoldman needs Node 22.23.4 or later. `site/package.json` states it. Users still need only Node 22.13 or later to run the plugin.

## Consequences

- Rule changes reach the site on the next build, with no copy to update.
- Contributors on Node 22.13 to 22.23.3 must upgrade to run `pnpm check`. CI already runs the latest Node 22 and 24.
- `pnpm test` takes a few seconds longer for the site build.
