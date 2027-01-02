/**
 * Translation catalogues. See docs/TRANSLATIONS.md.
 *
 *   npx tsx scripts/i18n.ts extract <folder>   write <area>-<n>.json: [{ key, where, te }]
 *   npx tsx scripts/i18n.ts import <folder>    check the filled files, write the dictionaries of the apps
 *   npx tsx scripts/i18n.ts check              count what is missing; fails on a broken translation
 *
 * Every source file is compiled the way the app is (automatic JSX), so a key is exactly the text and
 * slots that the runtime sees.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const WEB = path.resolve(__dirname, '..');
const RIDER = path.resolve(WEB, '../rider-native');
const ADMIN_APP = path.resolve(WEB, '../admin-native');
const KITCHEN_APP = path.resolve(WEB, '../kitchen-native');
const PER_FILE = 700;
const AREAS = ['shared', 'customer', 'staff', 'admin', 'platform', 'rider-web', 'server', 'rider-app', 'admin-app', 'kitchen-app'] as const;
type Area = (typeof AREAS)[number];
const APPS: Partial<Record<Area, string>> = { 'rider-app': RIDER, 'admin-app': ADMIN_APP, 'kitchen-app': KITCHEN_APP };
const dictionaryFile = (a: Area) => (APPS[a] ? path.join(APPS[a], 'lib/i18n/te.json') : path.join(WEB, `src/i18n/te/${a}.json`));

/** Stays English: printed paper, sample data, SMS and email templates, developer-only text. */
const SKIP = [
  /\/lib\/(partner-terms|bill-ticket|branded-xlsx|kot-ticket|test-ticket|print-ticket|kot|food-images|msg91-otp|rider-consent|menu-paste|photo-match|veg-mark)\.ts$/,
  /\/src\/i18n\//, /\/api\/dev\//, /opengraph-image|sitemap|robots|manifest/, /onboarding\/menu-templates|seed-content|\/fixtures|indian-menu-catalog|training-defaults/,
  /\/server\/(exports|invoice-pdf|env-check|remove-customers|system-cleanup|published-passwords|notify-templates|log|maintenance|clean-start|veg-marks)\.ts$/,
  /\/server\/(observability|jobs|novaryq|cache|notifications)\//, /\/kot\/route\.ts$/, /\.test\.tsx?$/, /\/scripts\//,
];

/* ───────────── which strings are for people ───────────── */
const TEXT_PROP = /^(label|title|subtitle|text|message|error|description|desc|hint|help|helper|note|body|heading|header|placeholder|caption|tooltip|cta|copy|summary|detail|details|question|answer|q|a|reason|empty|emptyText|name|badge|tagline|eyebrow|blurb|short|long|sub|lead|warning|success|action|alt|when|what|why|how|steps?|tips?|items?|points?|bullets?|lines?|confirmLabel|cancelLabel|buttonLabel|unit|suffix|prefix|doing|aria-.*|accessibility(Label|Hint)|.*(Label|Text|Title|Message|Hint|Copy|Description|Note))$/;
const DATA_PROP = /^(className|.*ClassName|class|style|id|key|href|src|type|variant|size|role|method|name|value|defaultValue|htmlFor|target|rel|autoComplete|inputMode|pattern|accept|tone|color|icon|status|code|kind|mode|slug|path|url|pathname|data-.*|event|action|sort|field|column|d|viewBox|fill|stroke|fontFamily|testID|translate)$/;
const DATA_CALL = /^(cn|clsx|cva|twMerge|fetch|require|import|includes|startsWith|endsWith|indexOf|split|join|replace|replaceAll|match|test|get|set|has|delete|append|getItem|setItem|querySelector|querySelectorAll|getElementById|addEventListener|removeEventListener|createElement|setAttribute|getAttribute|debug|log|info|warn|audit|writeAudit|logError|toLocaleString|toLocaleDateString|toLocaleTimeString|DateTimeFormat|NumberFormat|useState_|z|enum|literal|$queryRaw|raw|push_|createHash|update|track|emit|publish|RegExp|localFont)$/;
const TEXT_NAME = /fallback|label|text|copy|title|message|hint|error|reason|desc|note|help|name|status|state|tab|step|faq|heading|option|filter|^sub$/i;

/** Names, codes, units and messages only a programmer meets, by the reason why they have no Telugu. */
const STAYS_ENGLISH = new Set(Object.values(JSON.parse(readFileSync(path.join(__dirname, 'i18n-stays-english.json'), 'utf8')) as Record<string, string[]>).flat());
const STYLE = /(calc|rotate|repeat|translate[XY]?|scale[XY]?)\(|\((min|max)-width|\((pointer|prefers-[a-z-]+|display-mode): |-\[[#\d]|\[[&a-z=-]+\]:|sans-serif$|, serif$|^box-shadow:|^(-?\d+(px|%)? ?){2,4}$|^(opacity|transform|fill-bar|pulse) [\d.{]|max-age=/;

const human = (s: string) => {
  const words = s.replace(/\{\d+\}/g, ' ').trim();
  if (STYLE.test(s)) return false;
  if (!/[A-Za-z]{2}/.test(words) || s.includes('{{') || /^(https?:|\/|#|\.|mailto:|tel:|data:|@)/.test(words)) return false;
  if (/^[a-z0-9_.:/@-]+$/i.test(words) && !/^[A-Z][a-z]+$/.test(words) && !/^[A-Z][a-z]+(-[a-z]+)+$/.test(words)) return false;
  if (/^[a-z/-]+; [a-z]/.test(words) || /Max-Age=/.test(words)) return false;
  if (/^[A-Z0-9_ ]+$/.test(words) && /_/.test(words)) return false;
  if (/^\d{1,2} [A-Z][a-z]+ \d{4}$/.test(words)) return false; // a date, such as "Last updated"
  if (/:\/\//.test(words) || /^[a-z-]+:( |$)/.test(words) || (/^[a-z0-9 -]+$/.test(words) && /\w-\w/.test(words))) return false;
  if (/(^|\s)(flex|grid|px-\d|py-\d|text-(xs|sm|muted|\[)|bg-|border-|rounded|hover:|md:|sm:|size-\d|w-\d|h-\d|gap-\d)/.test(words)) return false;
  if (/^(SELECT|INSERT|UPDATE|DELETE|WITH|ALTER) /.test(words) || /[{}]|<\/?\w|=>|\\u|;\S|\w:\s*[^\s;]+;|\bvar\(|rgba?\(|gradient\(/.test(words)) return false;
  return /^[^a-z]*[A-Z]/.test(words) || /\s/.test(words);
};
/** Text written straight into an element is always for people, also "or" and "min". */
const inElement = (s: string) => !s.includes('{{') && /[A-Za-z]{2}/.test(s.replace(/\{\d+\}/g, '')) && !/^(https?:|\/)/.test(s.trim());

const TOPICS = 'content/help/categories.json';
const CODE = /^[A-Z]+_[A-Z_]+: /;

/* ───────────── reading one file ───────────── */
export interface Found { key: string; slots?: string[] }

export function readFile(file: string, source: string, server: boolean): Found[] {
  const js = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
  }).outputText;
  const sf = ts.createSourceFile('x.js', js, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS);
  const found = new Map<string, Found>();
  const add = (raw: string, slots: string[] | undefined, ok: (s: string) => boolean) => {
    // The server sends "ZONE_UNAVAILABLE: We do not deliver here." without its code.
    const key = raw.trim().replace(CODE, '');
    if (key.length <= 1000 && ok(key) && !found.has(key)) found.set(key, slots?.length ? { key, slots } : { key });
  };
  const short = (n: ts.Node) =>
    n.getText(sf).replace(/\s+/g, ' ').replace(/_jsxs?\("?([\w.]+)"?, \{(?:(?!children:|_jsx).)*(?:children: )?/g, '<$1> ').slice(0, 120);
  const literal = (n: ts.Node): n is ts.StringLiteralLike => ts.isStringLiteralLike(n);
  const isJsx = (n: ts.Node): n is ts.CallExpression => ts.isCallExpression(n) && /^_jsxs?$/.test(n.expression.getText(sf));

  /** An element, or a condition around one, that shows no text: an icon beside a label is not part of the sentence. */
  const silent = (n: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(n)) return silent(n.expression);
    if (ts.isConditionalExpression(n)) return silent(n.whenTrue) && silent(n.whenFalse);
    if (ts.isBinaryExpression(n)) return n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && silent(n.right);
    if (n.kind === ts.SyntaxKind.NullKeyword || n.kind === ts.SyntaxKind.FalseKeyword) return true;
    if (!isJsx(n)) return false;
    const props = n.arguments[1];
    return !!props && ts.isObjectLiteralExpression(props) && !props.properties.some((p) => p.name?.getText(sf) === 'children');
  };

  /** The children of an element: text runs joined by slots, one key for a sentence. */
  const children = (list: readonly ts.Expression[]) => {
    type Piece = { text: string } | { node: ts.Expression };
    const pieces: Piece[] = [];
    for (const e of list) {
      const prev = pieces[pieces.length - 1];
      if (literal(e) && prev && 'text' in prev && (!e.text.trim() || !prev.text.trim())) prev.text += e.text;
      else if (literal(e)) pieces.push({ text: e.text });
      else pieces.push({ node: e });
    }
    while (pieces.length && 'node' in pieces[0]! && silent(pieces[0].node)) pieces.shift();
    while (pieces.length && 'node' in pieces[pieces.length - 1]! && silent((pieces[pieces.length - 1] as { node: ts.Expression }).node)) pieces.pop();
    // Spaces beside a removed icon stay outside the sentence.
    const slots: string[] = [];
    const key = pieces.map((p) => ('text' in p ? p.text : `{${slots.push(short(p.node)) - 1}}`)).join('');
    add(key, slots, inElement);
  };

  const template = (n: ts.Expression): { key: string; slots: string[] } | undefined => {
    const slots: string[] = [];
    const go = (e: ts.Expression): string => {
      if (literal(e)) return e.text;
      if (ts.isTemplateExpression(e)) return e.head.text + e.templateSpans.map((s) => `{${slots.push(short(s.expression)) - 1}}${s.literal.text}`).join('');
      if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) return go(e.left) + go(e.right);
      return `{${slots.push(short(e)) - 1}}`;
    };
    if (literal(n) || ts.isTemplateExpression(n)) return { key: go(n), slots };
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const key = go(n);
      return /[A-Za-z]{2}/.test(key.replace(/\{\d+\}/g, '')) ? { key, slots } : undefined;
    }
    return undefined;
  };

  /** `word`: a literal that fills a slot, such as "on" or "pickup". */
  type Where = 'element' | 'text' | 'word' | 'maybe' | 'no';
  const accept = (where: Where) => (where === 'element' || where === 'word' ? inElement : where === 'no' || (server && where !== 'text') ? () => false : where === 'text' ? (k: string) => human(k) || /^\{0\} [a-z]{3,}( [a-z]+)*$/.test(k) : human);

  const visit = (n: ts.Node, where: Where): void => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isRegularExpressionLiteral(n)) return;
    if (isJsx(n)) {
      const [type, props] = n.arguments;
      const tag = type && literal(type) ? type.text : '';
      if (['style', 'script'].includes(tag) || !props || !ts.isObjectLiteralExpression(props)) return void (props && visit(props, 'no'));
      const optOut = ['code', 'pre', 'kbd', 'samp'].includes(tag) || props.properties.some((p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === 'translate' && literal(p.initializer) && p.initializer.text === 'no');
      for (const p of props.properties) {
        if (!ts.isPropertyAssignment(p)) { visit(p, 'maybe'); continue; }
        const name = ts.isStringLiteral(p.name) ? p.name.text : p.name.getText(sf);
        if (name === 'children') {
          if (ts.isArrayLiteralExpression(p.initializer)) {
            if (!optOut) children(p.initializer.elements);
            for (const e of p.initializer.elements) if (!literal(e)) visit(e, optOut ? 'no' : 'element');
          } else visit(p.initializer, optOut ? 'no' : 'element');
        } else if (/^on[A-Z]/.test(name)) visit(p.initializer, 'maybe');
        else if (['aria-label', 'placeholder', 'alt', 'title', 'label', 'subtitle', 'description', 'accessibilityLabel', 'accessibilityHint'].includes(name)) visit(p.initializer, 'element');
        else visit(p.initializer, DATA_PROP.test(name) ? 'no' : TEXT_PROP.test(name) ? 'text' : 'maybe');
      }
      for (const a of n.arguments.slice(2)) visit(a, 'no');
      return;
    }
    const whole = ts.isExpression(n) ? template(n) : undefined;
    if (whole) {
      add(whole.key, whole.slots, accept(where));
      const slotWhere: Where = accept(where)(whole.key) ? 'word' : where === 'no' ? 'no' : 'maybe';
      const inner = (e: ts.Node): void => {
        if (ts.isTemplateExpression(e)) e.templateSpans.forEach((s) => visit(s.expression, slotWhere));
        else if (ts.isBinaryExpression(e) && template(e as ts.Expression)) { inner(e.left); inner(e.right); }
        else if (!literal(e)) visit(e, slotWhere);
      };
      return inner(n);
    }
    if (ts.isConditionalExpression(n)) {
      visit(n.condition, 'no');
      // 'dish' or 'dishes': the translator writes {0|one|other}.
      if (where === 'word' && /== 1$/.test(n.condition.getText(sf)) && literal(n.whenTrue)) return;
      visit(n.whenTrue, where);
      return visit(n.whenFalse, where);
    }
    if (ts.isParenthesizedExpression(n)) return visit(n.expression, where);
    if (ts.isBinaryExpression(n)) {
      const op = n.operatorToken.kind;
      if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.EqualsToken) {
        visit(n.left, op === ts.SyntaxKind.EqualsToken ? 'no' : where);
        return visit(n.right, where);
      }
      if (op === ts.SyntaxKind.AmpersandAmpersandToken) { visit(n.left, 'no'); return visit(n.right, where); }
      visit(n.left, 'no');
      return visit(n.right, 'no');
    }
    if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
      const callee = n.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : callee.getText(sf);
      const owner = ts.isPropertyAccessExpression(callee) ? callee.expression.getText(sf) : '';
      const says = /^toast/.test(owner) || /^(alert|confirm|prompt|t|say|tellRider|notify|fail|bad|badRequest|refuse|setError|setErr|setMsg|setMessage|setNotice)$/.test(name) || /Error$/.test(name) || (owner === 'Alert' && name === 'alert') || /^set.*(Error|Message|Notice|Status)$/.test(name);
      const quiet = owner === 'console' || owner === 'log' || owner === 'logger' || (!says && DATA_CALL.test(name));
      visit(callee, 'no');
      for (const a of n.arguments ?? []) {
        const fn = ts.isArrowFunction(a) || ts.isFunctionExpression(a);
        visit(a, fn ? 'maybe' : quiet ? 'no' : says ? 'text' : where === 'element' || where === 'text' || where === 'word' ? 'maybe' : where);
      }
      return;
    }
    if (ts.isPropertyAssignment(n)) {
      const name = ts.isStringLiteral(n.name) ? n.name.text : n.name.getText(sf);
      const holder = (() => { let p: ts.Node = n.parent; while (p && !ts.isVariableDeclaration(p) && !ts.isStatement(p)) p = p.parent; return p && ts.isVariableDeclaration(p) ? p.name.getText(sf) : ''; })();
      const next: Where = /^(label|title|description|message|error|hint|text|name|action|body|reason)$/.test(name) ? (name === 'name' || name === 'action' ? (server ? 'no' : 'maybe') : 'text')
        : DATA_PROP.test(name) ? 'no' : TEXT_PROP.test(name) || TEXT_NAME.test(holder) ? 'text' : 'maybe';
      return visit(n.initializer, next);
    }
    if (ts.isElementAccessExpression(n)) { visit(n.expression, 'no'); return visit(n.argumentExpression, 'no'); }
    if (ts.isCaseClause(n)) { visit(n.expression, 'no'); n.statements.forEach((s) => visit(s, 'maybe')); return; }
    if (ts.isVariableDeclaration(n)) return void (n.initializer && visit(n.initializer, TEXT_NAME.test(n.name.getText(sf)) ? 'text' : 'maybe'));
    if (ts.isReturnStatement(n)) return void (n.expression && visit(n.expression, where === 'no' ? 'no' : 'maybe'));
    if (ts.isArrowFunction(n) || ts.isFunctionLike(n)) {
      const { body, parameters } = n as ts.FunctionLikeDeclaration;
      // Texts a component shows when it is given none: ({ title = 'Order notifications' }) => …
      for (const p of parameters) if (ts.isObjectBindingPattern(p.name)) for (const e of p.name.elements) if (e.initializer) {
        const name = (e.propertyName ?? e.name).getText(sf);
        visit(e.initializer, !server && !DATA_PROP.test(name) && TEXT_PROP.test(name) ? 'text' : 'no');
      }
      return void (body && visit(body, where === 'element' ? 'element' : 'maybe'));
    }
    const pass: Where = ts.isArrayLiteralExpression(n) || ts.isObjectLiteralExpression(n) || ts.isSpreadElement(n) || ts.isAwaitExpression(n) || ts.isBlock(n) ? where : 'maybe';
    ts.forEachChild(n, (c) => visit(c, where === 'no' && pass === 'maybe' ? 'no' : ts.isBlock(n) && where === 'element' ? 'maybe' : pass));
  };
  ts.forEachChild(sf, (c) => visit(c, 'maybe'));
  return [...found.values()];
}

/* ───────────── the whole project ───────────── */
/** Server messages that only the restaurant and platform screens show, and the menu import that both have. */
const STAFF = /\/app\/api\/(admin|platform|kitchen)\/|\/server\/(pg|integrations|reviews|kyc-verifiers|payments|razorpay|menu-io|menu-history|menu-review|test-accounts|platform-user-admin|storefront-cms|data-retention|permissions)[./]|\/app\/admin\/menu\/(import-review|change-list|bulk-dialogs)\./;

const files = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts') ? [path.join(dir, e.name)] : []))
    : [];

function appArea(file: string): Area | undefined {
  const [top, second] = path.relative(path.join(WEB, 'src/app'), file).split(path.sep);
  if (top === '..' || top === 'api') return undefined;
  if (top === 'admin' || top === 'kitchen') return 'admin';
  if (top === 'platform') return 'platform';
  if (top === 'rider') return 'rider-web';
  return second === undefined || top === '_components' ? 'shared' : 'customer';
}

/** The areas whose pages reach each file by its imports. */
function reach(all: string[]): Map<string, Set<Area>> {
  const known = new Set(all);
  const imports = new Map(all.map((f) => {
    const list = [...readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!);
    return [f, list.flatMap((i) => {
      const base = i.startsWith('@/') ? path.join(WEB, 'src', i.slice(2)) : i.startsWith('.') ? path.resolve(path.dirname(f), i) : '';
      return base ? [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].filter((c) => known.has(c)) : [];
    })] as const;
  }));
  const areas = new Map<string, Set<Area>>();
  for (const start of all) {
    const area = appArea(start);
    if (!area) continue;
    const todo = [start];
    while (todo.length) {
      const f = todo.pop()!;
      const set = areas.get(f) ?? areas.set(f, new Set()).get(f)!;
      if (set.has(area)) continue;
      set.add(area);
      todo.push(...imports.get(f)!);
    }
  }
  return areas;
}

export interface Entry { key: string; where: string; te: string }
export function catalogue(): Record<Area, Entry[]> {
  const out = Object.fromEntries(AREAS.map((a) => [a, [] as Entry[]])) as Record<Area, Entry[]>;
  const uses = new Map<string, { areas: Set<Area>; where: string; count: number }>();
  const web = files(path.join(WEB, 'src'));
  const reached = reach(web);
  const where = (f: string, root: string, x: Found) =>
    path.relative(root, f) + (x.slots ? ` | ${x.slots.map((s, i) => `{${i}} = ${s}`).join(' ; ')}` : '');
  for (const f of web) {
    if (SKIP.some((r) => r.test(f))) continue;
    const server = /\/src\/(server|app\/api)\//.test(f) || /\/src\/middleware\.ts$/.test(f);
    const own = reached.get(f);
    const area: Area = STAFF.test(f) ? 'staff' : server ? 'server' : own?.size === 1 ? [...own][0]! : 'shared';
    for (const x of readFile(f, readFileSync(f, 'utf8'), server)) {
      const u = uses.get(x.key) ?? uses.set(x.key, { areas: new Set(), where: where(f, path.join(WEB, 'src'), x), count: 0 }).get(x.key)!;
      u.areas.add(area);
      u.count++;
    }
  }
  // One key, one translation: a text of two areas belongs to the file that both load.
  const home = (areas: Area[]): Area => (areas.length === 1 ? areas[0]! : areas.every((a) => ['staff', 'admin', 'platform'].includes(a)) ? 'staff' : 'shared');
  for (const [key, u] of uses) out[home([...u.areas])].push({ key, where: u.where + (u.count > 1 ? ` (+${u.count - 1} files)` : ''), te: '' });
  const shown = new Set(AREAS.flatMap((a) => out[a].map((e) => e.key)));
  // Help topics are stored in the database; their English is this file.
  for (const c of JSON.parse(readFileSync(path.join(WEB, 'content/help/categories.json'), 'utf8')) as { title: string; description?: string }[])
    for (const key of [c.title, c.description]) {
      if (!key) continue;
      if (!shown.has(key) && shown.add(key)) out.shared.push({ key, where: TOPICS, te: '' });
      if (!out['rider-app'].some((e) => e.key === key)) out['rider-app'].push({ key, where: TOPICS, te: '' });
    }
  for (const [area, root] of Object.entries(APPS) as [Area, string][]) {
    const seen = new Set<string>();
    for (const f of ['app', 'components', 'lib'].flatMap((d) => files(path.join(root, d)))) {
      if (/\/lib\/i18n\//.test(f)) continue;
      for (const x of readFile(f, readFileSync(f, 'utf8'), false)) {
        if (seen.has(x.key)) continue;
        seen.add(x.key);
        out[area].push({ key: x.key, where: where(f, root, x), te: '' });
      }
    }
  }
  for (const a of AREAS) {
    out[a] = out[a].filter((e) => !STAYS_ENGLISH.has(e.key));
    out[a].sort((x, y) => x.where.localeCompare(y.where, 'en'));
    const have = dictionary(a);
    for (const e of out[a]) e.te = have[e.key] ?? '';
  }
  return out;
}
const dictionary = (a: Area): Record<string, string> => (existsSync(dictionaryFile(a)) ? JSON.parse(readFileSync(dictionaryFile(a), 'utf8')) : {});

/* ───────────── checking a translation ───────────── */
/** Braces meant to be read, such as {name} in a help text: allowed only when the English has the same ones. */
const shownBraces = (s: string) => [...s.matchAll(/\{[a-z]+\}/g)].map((m) => m[0]).sort().join();
const slotsOf = (s: string) => [...new Set([...s.matchAll(/\{(\d+)(?:\|[^{}]*)?\}/g)].map((m) => m[1]!))].sort();
/** Slots that only carry an English plural ('' or 's', 'dish' or 'dishes') may go; every other slot must stay. */
const plural = (where: string, slot: string) =>
  new RegExp(`\\{${slot}\\} = [^;]*(?:[!=]== 1|> 1) \\? (['"])[A-Za-z ]*\\1 : (['"])[A-Za-z ]*\\2`).test(where);
/** So may a bold word such as "not": the Telugu verb says it. A link, a button or a value may not. */
const emphasis = (where: string, slot: string) => new RegExp(`\\{${slot}\\} = <(b|strong|em|i|span)> "[^"{}]*" \\}\\)`).test(where);
export function problem(e: Entry): string | undefined {
  if (!e.te) return undefined;
  if (!e.te.trim() || e.te !== e.te.trim()) return 'empty or has spaces at an end';
  const want = slotsOf(e.key);
  const have = slotsOf(e.te);
  const extra = have.filter((s) => !want.includes(s));
  const lost = want.filter((s) => !have.includes(s) && !plural(e.where, s) && !emphasis(e.where, s));
  if (extra.length) return `unknown slot {${extra[0]}}`;
  if (lost.length) return `lost slot {${lost[0]}}`;
  const rest = e.te.replace(/\{\d+(\|[^|{}]*\|[^|{}]*)?\}/g, '');
  if (/[{}]/.test(shownBraces(rest) === shownBraces(e.key) ? rest.replace(/\{[a-z]+\}/g, '') : rest)) return 'broken slot';
  return undefined;
}

/** The website is one place; each app has its own meanings ("About"). */
const textId = (area: string, key: string) => `${/^(rider|admin|kitchen)-app/.exec(area)?.[0] ?? 'web'}\n${key}`;
function filled(folder: string): Map<string, string> {
  const texts = new Map<string, string>();
  for (const f of readdirSync(folder).filter((x) => x.endsWith('.json')).sort())
    for (const e of JSON.parse(readFileSync(path.join(folder, f), 'utf8')) as Entry[]) {
      const id = textId(f, e.key.replace(CODE, ''));
      if (!texts.get(id)) texts.set(id, e.te.replace(CODE, ''));
    }
  return texts;
}

function main([command, folder]: string[]) {
  const all = catalogue();
  // Into a folder with files: only what they do not have yet, as <area>-extra.json.
  if (command === 'extract' && folder && existsSync(folder) && readdirSync(folder).some((f) => f.endsWith('.json'))) {
    const have = filled(folder);
    const files = readdirSync(folder);
    for (const a of AREAS) {
      const file = path.join(folder, `${a}-extra.json`);
      const extra = all[a].filter((e) => !have.has(textId(e.where === TOPICS ? 'shared' : a, e.key)));
      if (!extra.length) continue;
      const before = files.includes(path.basename(file)) ? (JSON.parse(readFileSync(file, 'utf8')) as Entry[]) : [];
      writeFileSync(file, JSON.stringify([...before, ...extra], null, 1) + '\n');
      console.log(`${a}-extra.json: ${extra.length} new texts`);
    }
  } else if (command === 'extract' && folder) {
    mkdirSync(folder, { recursive: true });
    for (const a of AREAS)
      for (let i = 0; i * PER_FILE < all[a].length; i++) {
        const name = all[a].length > PER_FILE ? `${a}-${i + 1}` : a;
        writeFileSync(path.join(folder, `${name}.json`), JSON.stringify(all[a].slice(i * PER_FILE, (i + 1) * PER_FILE), null, 1) + '\n');
      }
  }
  if (command === 'import' && folder) {
    const done = filled(folder);
    for (const a of AREAS) for (const e of all[a]) e.te = done.get(textId(e.where === TOPICS ? 'shared' : a, e.key)) || e.te;
  }
  let bad = 0;
  for (const a of AREAS) {
    const wrong = all[a].filter((e) => problem(e));
    bad += wrong.length;
    for (const e of wrong) console.error(`${a}: ${problem(e)}\n  ${e.key}\n  ${e.te}`);
    console.log(`${a}: ${all[a].length} texts, ${all[a].filter((e) => !e.te).length} missing, ${wrong.length} wrong`);
    if (command === 'import') {
      const good = all[a].filter((e) => e.te && !problem(e));
      // A key that is not found in the code stays: a text built from parts, or a text of an older rider app.
      const before = existsSync(dictionaryFile(a)) ? (JSON.parse(readFileSync(dictionaryFile(a), 'utf8')) as Record<string, string>) : {};
      const kept = { ...before, ...Object.fromEntries(good.map((e) => [e.key, e.te])) };
      mkdirSync(path.dirname(dictionaryFile(a)), { recursive: true });
      writeFileSync(dictionaryFile(a), JSON.stringify(Object.fromEntries(Object.entries(kept).sort(([x], [y]) => (x < y ? -1 : 1))), null, 1) + '\n');
    }
  }
  if (bad) process.exit(1);
}
if (require.main === module) main(process.argv.slice(2));
