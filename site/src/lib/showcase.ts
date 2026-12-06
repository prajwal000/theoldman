// The examples on the home page. Tests run theoldman's own hook scripts on them, so every rule ID
// and message shown here is what the plugin really reports.

export interface Finding {
  /** 1-based line in BEFORE_CODE. */
  line: number;
  label: string;
  note: string;
}

export const EXAMPLE_PATH = 'src/app/api/orders/route.ts';

export const BEFORE_CODE = [
  'export async function GET(req: any) {',
  "  const id = new URL(req.url).searchParams.get('id');",
  "  console.log('fetching order', id);",
  '  // Updated to use a raw query',
  '  const rows = await db.$queryRawUnsafe(`SELECT * FROM "Order" WHERE id = ${id}`);',
  '  return Response.json(rows[0]);',
  '}',
];

/** The check hook's report on BEFORE_CODE, line for line, as Claude receives it. */
export const CHECK_REPORT = [
  `OLDMAN-C01 ${EXAMPLE_PATH}:4 Move change notes to the commit message; a comment should say why the code is as it is.`,
  `OLDMAN-Q01 ${EXAMPLE_PATH}:1 Replace any with a real type, or with unknown and a type guard.`,
  `OLDMAN-Q02 ${EXAMPLE_PATH}:3 Remove the console.log or console.debug, or use the project's logger.`,
];

/** What theoldman's edit checks report on BEFORE_CODE, in line order. */
export const CHECK_FINDINGS: Finding[] = [
  { line: 1, label: 'OLDMAN-Q01', note: '`any` instead of a real type' },
  { line: 3, label: 'OLDMAN-Q02', note: 'leftover `console.log`' },
  { line: 4, label: 'OLDMAN-C01', note: 'change narration in a comment' },
];

/**
 * Problems in BEFORE_CODE that need the reviewer subagent, because a line check cannot see them.
 * Both break rules in the security rules skill; the reviewer is a model, so no test runs it here.
 */
export const REVIEW_FINDINGS: Finding[] = [
  { line: 1, label: 'Critical', note: 'no sign-in or ownership check: anyone can read any order' },
  { line: 5, label: 'Critical', note: 'SQL built from the query string: SQL injection' },
];

export const AFTER_CODE = [
  'export async function GET(request: Request): Promise<Response> {',
  '  const user = await requireUser(request);',
  "  const id = new URL(request.url).searchParams.get('id');",
  "  if (id === null) return jsonError(400, 'id is required');",
  "  // Scoped to the signed-in user, so one customer can never read another's order.",
  '  const order = await db.order.findFirst({ where: { id, userId: user.id } });',
  "  if (order === null) return jsonError(404, 'order not found');",
  '  return Response.json(order);',
  '}',
];

export const GUARD_COMMAND = 'git push --force origin main';

/** The guard's reason for blocking GUARD_COMMAND, exactly as Claude receives it. */
export const GUARD_REASON =
  'OLDMAN-G01: force-pushing to main rewrites history others depend on. Push to a new branch and open a pull request, or ask the user to run it themselves.';
