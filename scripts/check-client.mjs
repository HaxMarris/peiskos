// Checks the web client's scripts, which index.html loads in order as plain scripts sharing one global scope:
// - each one parses,
// - no two declare the same top-level name,
// - nothing that runs while a script loads uses something from a script that loads after it,
// - every top-level name is used somewhere,
// - each one is the same program once the server has taken its comments out,
// - (with ESLint installed) no undefined or unused names and a few other likely mistakes.
// Run: node scripts/check-client.mjs   (CI installs acorn, eslint and globals first)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withoutComments } from '../server/src/strip-comments.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(process.env.TOOLS_DIR ? join(process.env.TOOLS_DIR, 'x.js') : import.meta.url);
const acorn = require('acorn');

// The scripts, in the order index.html loads them.
const html = readFileSync(join(root, 'client/index.html'), 'utf8');
const files = [...html.matchAll(/<script src="(js\/[\w.-]+\.js)"><\/script>/g)].map((m) => m[1]);
if (!files.length) fail('No js/*.js scripts found in client/index.html');
// The casino's scripts are listed in <template id="casino-files"> and load later, when it's needed
// (casino-load.js). They count as loading after all the others.
const lazyHtml = html.match(/<template id="casino-files">([\s\S]*?)<\/template>/)?.[1] ?? '';
const lazy = new Set([...lazyHtml.matchAll(/<script src="(js\/[\w.-]+\.js)"><\/script>/g)].map((m) => m[1]));

const read = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : '');

const problems = [];
const sources = files.map((f) => readFileSync(join(root, 'client', f), 'utf8'));
const asts = sources.map((code, i) => {
  try {
    return acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
  } catch (err) {
    fail(`${files[i]}: ${err.message}`);
  }
});

// The server sends the scripts without their comments (server/src/strip-comments.ts).
const tokens = (code) => [...acorn.tokenizer(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true })]
  .map((t) => `${t.loc.start.line} ${t.type.label} ${t.value instanceof RegExp || typeof t.value === 'object' ? JSON.stringify(t.value?.pattern ?? t.value) : t.value}`);
for (const [i, name] of [...files.entries(), ['sw', 'sw.js'], ['theme', 'theme.js']]) {
  const code = sources[i] ?? readFileSync(join(root, 'client', name), 'utf8');
  const before = tokens(code), after = tokens(withoutComments(code));
  const at = before.findIndex((t, n) => t !== after[n]);
  if (at >= 0 || before.length !== after.length) problems.push(`${name}:${before[at]?.split(' ')[0] ?? '?'}: a line here looks like a comment but is part of the code, and the server would leave it out`);
}
for (const name of ['style.css', 'casino.css']) {
  const code = readFileSync(join(root, 'client', name), 'utf8');
  const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
  if (bare(code) !== bare(withoutComments(code))) problems.push(`${name}: the server would take out more than its comments`);
}

// Top-level names, and which script declares each.
const declaredIn = new Map();
const fnBodies = new Map();
const namesOf = (pattern, out = []) => {
  if (!pattern) return out;
  if (pattern.type === 'Identifier') out.push(pattern.name);
  else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((p) => namesOf(p.type === 'RestElement' ? p.argument : p.value, out));
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((e) => namesOf(e, out));
  else if (pattern.type === 'RestElement') namesOf(pattern.argument, out);
  else if (pattern.type === 'AssignmentPattern') namesOf(pattern.left, out);
  return out;
};
asts.forEach((ast, i) => {
  for (const node of ast.body) {
    const names = node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration' ? [node.id.name]
      : node.type === 'VariableDeclaration' ? node.declarations.flatMap((d) => namesOf(d.id)) : [];
    for (const name of names) {
      if (declaredIn.has(name)) problems.push(`${files[i]}:${node.loc.start.line}: "${name}" is already declared in ${files[declaredIn.get(name)]}`);
      else declaredIn.set(name, i);
    }
    if (node.type === 'FunctionDeclaration') fnBodies.set(node.id.name, node.body);
    // const f = () => {...} and const f = function () {...} run only when called, like declarations.
    if (node.type === 'VariableDeclaration')
      for (const d of node.declarations)
        if (d.id.type === 'Identifier' && /FunctionExpression|ArrowFunctionExpression/.test(d.init?.type ?? '')) fnBodies.set(d.id.name, d.init.body);
  }
});

// Names nothing uses. A name also counts as used by the page itself and by the game pages that load a script from js/.
const everywhere = [...sources, html, ...readdirSync(join(root, 'client/games'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && /src="\.\.\/\.\.\/js\//.test(read(`client/games/${d.name}/index.html`)))
  .flatMap((d) => readdirSync(join(root, 'client/games', d.name)).filter((f) => f.endsWith('.js')).map((f) => read(`client/games/${d.name}/${f}`)))].join('\n');
const uses = new Map();
for (const [word] of everywhere.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '').matchAll(/[\w$]+/g)) uses.set(word, (uses.get(word) ?? 0) + 1);
for (const [name, i] of declaredIn) if ((uses.get(name) ?? 0) < 2) problems.push(`${files[i]}: nothing uses "${name}"`);

// What runs while a script loads: its top-level statements, IIFEs, and the functions they call (followed).
const isFn = (n) => n && /^(FunctionExpression|ArrowFunctionExpression|FunctionDeclaration)$/.test(n.type);
function walk(node, visit, parent = null) {
  if (!node || typeof node.type !== 'string') return;
  if (isFn(node) && !(parent?.type === 'CallExpression' && parent.callee === node)) return; // not run now
  if (node.type === 'MethodDefinition' || (node.type === 'Property' && isFn(node.value) && node.method)) return;
  visit(node, parent);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => walk(c, visit, node));
    else if (v && typeof v.type === 'string') walk(v, visit, node);
  }
}
function check(fileIndex, node, seen, via) {
  walk(node, (n, parent) => {
    if (n.type !== 'Identifier') return;
    if (parent?.type === 'MemberExpression' && parent.property === n && !parent.computed) return;
    if (parent?.type === 'Property' && parent.key === n && !parent.computed && !parent.shorthand) return;
    const at = declaredIn.get(n.name);
    if (at === undefined) return;
    if (at > fileIndex) problems.push(`${files[fileIndex]}:${n.loc.start.line}: uses "${n.name}" from ${files[at]}, which loads later${via ? ` (via ${via})` : ''}`);
    const called = (parent?.type === 'CallExpression' || parent?.type === 'NewExpression') && parent.callee === n;
    if (called && fnBodies.has(n.name) && !seen.has(n.name)) {
      seen.add(n.name);
      check(fileIndex, fnBodies.get(n.name), seen, via ? `${via} → ${n.name}()` : `${n.name}()`);
    }
  });
}
asts.forEach((ast, i) => {
  for (const node of ast.body) {
    if (node.type === 'FunctionDeclaration') continue;
    if (node.type === 'VariableDeclaration') {
      for (const d of node.declarations) if (d.init && !isFn(d.init)) check(i, d.init, new Set(), null);
    } else check(i, node, new Set(), null);
  }
});

// The rest of the app may not have the casino yet, so it reaches the casino's names only inside a function
// handed to whenCasino() or ifCasino().
const lazyIndex = new Set(files.map((f, i) => (lazy.has(f) ? i : -1)).filter((i) => i >= 0));
function walkAll(node, visit, parent = null) {
  if (!node || typeof node.type !== 'string') return;
  if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && /^(whenCasino|ifCasino)$/.test(node.callee.name)) return;
  visit(node, parent);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => walkAll(c, visit, node));
    else if (v && typeof v.type === 'string') walkAll(v, visit, node);
  }
}
asts.forEach((ast, i) => {
  if (lazyIndex.has(i)) return;
  walkAll(ast, (n, parent) => {
    if (n.type !== 'Identifier' || !lazyIndex.has(declaredIn.get(n.name))) return;
    if (parent?.type === 'MemberExpression' && parent.property === n && !parent.computed) return;
    if (parent?.type === 'Property' && parent.key === n && !parent.computed && !parent.shorthand) return;
    problems.push(`${files[i]}:${n.loc.start.line}: uses "${n.name}" from ${files[declaredIn.get(n.name)]}, which loads only when the casino is needed; wrap it in whenCasino(() => ...) or ifCasino(() => ...)`);
  });
});

// ESLint, over all the scripts together as the browser sees them.
let linted = false;
try {
  const { Linter } = require('eslint');
  const globals = require('globals');
  const linter = new Linter({ configType: 'flat' });
  const vendor = { LivekitClient: 'readonly', QRCode: 'readonly' };
  const config = {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: { ...globals.browser, ...vendor } },
    rules: {
      'no-undef': 'error', 'no-dupe-keys': 'error', 'no-dupe-args': 'error', 'no-duplicate-case': 'error',
      'no-unreachable': 'error', 'no-const-assign': 'error', 'no-self-assign': 'error', 'no-dupe-else-if': 'error',
      'no-unsafe-finally': 'error', 'use-isnan': 'error', 'valid-typeof': 'error', 'no-func-assign': 'error',
      'no-import-assign': 'error', 'no-obj-calls': 'error', 'no-unsafe-negation': 'error', 'getter-return': 'error',
      'no-unused-vars': ['error', { vars: 'local', args: 'after-used', ignoreRestSiblings: true, caughtErrors: 'none' }],
    },
  };
  // Each script is linted with the others' top-level names as globals, so lines stay true to each file.
  files.forEach((f, i) => {
    const others = Object.fromEntries([...declaredIn].filter(([, at]) => at !== i).map(([name]) => [name, 'writable']));
    const theme = { applyTheme: 'readonly' };
    for (const m of linter.verify(sources[i], { ...config, languageOptions: { ...config.languageOptions, globals: { ...config.languageOptions.globals, ...others, ...theme } } }, f))
      problems.push(`${f}:${m.line}: ${m.message} (${m.ruleId ?? 'parse'})`);
  });
  linted = true;
} catch (err) {
  if (err.code !== 'MODULE_NOT_FOUND') throw err;
}

if (problems.length) fail(problems.join('\n'));
console.log(`Client scripts OK: ${files.length} files, ${declaredIn.size} top-level names${linted ? ', ESLint clean' : ' (ESLint not installed, skipped)'}.`);

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
