// Checks for a Dynare .mod file, as you type: StochaTeX's own reading of the file (not Dynare's preprocessor),
// in plain words, with one-click fixes where a fix is safe. Also gives the notepad what it needs for colouring
// (the type of every declared name, the leads and lags), autocomplete (blocks, symbols) and the outline.
//
//   lintMod(text, { readFile, off }) -> { diagnostics, symbols, lags, blocks, outline, stats, macro }
//
// diagnostics: { from, to, severity: 'error' | 'warning' | 'info', rule, title, message, fixes: [{ label, changes }] , group? }
//   error   = Dynare would stop
//   warning = it may run, but probably not as meant (a slip)
//   info    = a question or a note
import { BLOCKS, DECLS, COMMANDS, REMOVED, SHOCK_WORDS, PRIORS, FUNCTIONS, RESERVED, STATEMENT_WORDS, ALL_OPTIONS } from './dynare-words.js';
import { expandMacros, mapBack, MACRO_PLACEHOLDER } from './mod-macro.js';

// ---- tokens ----------------------------------------------------------------------------------------------
// t: id, num, str, tex ($…$), op, nl (a line break; comments are skipped)
export function tokenize(text) {
  const toks = []; let i = 0; const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '\n') { toks.push({ t: 'nl', v: '\n', from: i, to: i + 1 }); i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f') { i++; continue; }
    if (c === '/' && text[i + 1] === '/' || c === '%') { while (i < n && text[i] !== '\n') i++; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2), end = e < 0 ? n : e + 2; if (text.slice(i, end).includes('\n')) toks.push({ t: 'nl', v: '\n', from: i, to: i }); i = end; continue; }
    if (c === '@' && text[i + 1] === '#') { while (i < n && text[i] !== '\n') i++; continue; }   // a macro line left in (only when not expanded)
    if (c === '_' && text.startsWith('_|_', i)) { toks.push({ t: 'op', v: '_|_', from: i, to: i + 3 }); i += 3; continue; }
    if (/[A-Za-z_]/.test(c)) { let j = i + 1; while (j < n && /\w/.test(text[j])) j++; toks.push({ t: 'id', v: text.slice(i, j), from: i, to: j }); i = j; continue; }
    if (/\d/.test(c) || c === '.' && /\d/.test(text[i + 1] || '')) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(i, i + 64)); toks.push({ t: 'num', v: m[0], from: i, to: i + m[0].length }); i += m[0].length; continue;
    }
    if (c === "'" || c === '"') { let j = i + 1; while (j < n && text[j] !== c && text[j] !== '\n') j++; toks.push({ t: 'str', v: text.slice(i + 1, j), from: i, to: Math.min(n, j + 1) }); i = j + 1; continue; }
    if (c === '$') { const e = text.indexOf('$', i + 1); const end = e < 0 || text.slice(i, e).includes('\n') ? i + 1 : e + 1; toks.push({ t: 'tex', v: text.slice(i, end), from: i, to: end }); i = end; continue; }
    const two = text.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) { toks.push({ t: 'op', v: two, from: i, to: i + 2 }); i += 2; continue; }
    toks.push({ t: 'op', v: c, from: i, to: i + 1 }); i++;
  }
  return toks;
}

// ---- small helpers -----------------------------------------------------------------------------------------
const isOp = (t, v) => t && t.t === 'op' && (v == null || t.v === v);
const CONT_END = new Set(['+', '-', '*', '/', '^', '=', ',', '(', '[', '<', '>', '==', '!=', '<=', '>=', '&&', '||', ':', '⟂', '_|_', '!', '#']);
const CONT_START = new Set(['+', '-', '*', '/', '^', '=', ',', ')', ']', '<', '>', '==', '!=', '<=', '>=', '&&', '||', ':', '⟂', '_|_']);
const endsOperand = (t) => t && (t.t === 'id' || t.t === 'num' || t.t === 'str' || t.t === 'tex' || isOp(t, ')') || isOp(t, ']'));
const startsOperand = (t) => t && (t.t === 'id' || t.t === 'num' || t.t === 'str' || isOp(t, '(') || isOp(t, '[') || isOp(t, '#'));
const STATEMENT = new Set(STATEMENT_WORDS);
// Damerau–Levenshtein distance, stopping early past `max`
export function distance(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = max + 1;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      best = Math.min(best, d[i][j]);
    }
    if (best > max) return max + 1;
  }
  return d[a.length][b.length];
}
// A known name close to `name`: same letters in other capitals, or one or two letters off
export function suggest(name, candidates) {
  const low = name.toLowerCase(), list = [...candidates];
  const sameCase = list.filter(c => c !== name && c.toLowerCase() === low);
  if (sameCase.length === 1) return { to: sameCase[0], kind: 'case' };
  if (sameCase.length > 1) return null;
  if (name.length < 3) return null;
  const lim = name.length >= 7 ? 2 : 1;
  const near = list.map(c => [c, distance(low, c.toLowerCase(), lim)]).filter(([c, d]) => d <= lim && c !== name).sort((a, b) => a[1] - b[1]);
  if (!near.length || (near[1] && near[1][1] === near[0][1])) return null;
  return { to: near[0][0], kind: 'near' };
}
const TYPE_WORD = { endo: 'an endogenous variable', exo: 'a shock (varexo)', exo_det: 'a deterministic exogenous variable', param: 'a parameter', local: 'a model-local variable', trend: 'a trend variable', hetero: 'a heterogeneity dimension', temp: 'a temporary of steady_state_model' };
const plural = (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;

// ---- statements ------------------------------------------------------------------------------------------
// Split the tokens into statements at ;. Where a ; is missing (the next line starts something new) the split
// is made anyway and remembered, so one missing ; gives one clear message and the rest is read correctly.
function splitStatements(toks) {
  const stmts = []; let cur = [], depth = 0, block = null;
  const nextSig = (k) => { while (k < toks.length && toks[k].t === 'nl') k++; return k; };
  const kindOf = (s) => {
    const h = s[0];
    if (h.t === 'id' && h.v === 'end' && s.length === 1) return 'end';
    if (!block) {
      if (h.t === 'id' && BLOCKS[h.v] && openerShape(s)) return 'opener';
      if (h.t === 'id' && (DECLS[h.v] || (COMMANDS[h.v] && !COMMANDS[h.v].expr))) return 'list';
      if (h.t === 'id' && isOp(s[1], '=')) return 'expr';
      if (h.t === 'id' && COMMANDS[h.v]?.expr) return 'expr';
      return 'list';
    }
    if (BLOCKS[block].kind === 'verbatim') return 'raw';
    if (BLOCKS[block].kind === 'model' && isOp(h, '[')) { const k = matchClose(s, 0); if (k === s.length - 1) return 'tagonly'; }
    return 'expr';
  };
  const finish = (endTok, missingAt) => {
    if (!cur.length) { if (endTok) stmts.push({ toks: [], end: endTok, block, empty: true }); return; }
    const s = { toks: cur, end: endTok || null, missing: missingAt ?? null, block };
    stmts.push(s); cur = []; depth = 0;
    const h = s.toks[0];
    if (!block && h.t === 'id' && BLOCKS[h.v] && openerShape(s.toks)) { block = h.v; s.opens = h.v; }
    else if (block && h.t === 'id' && h.v === 'end' && s.toks.length === 1) { s.closes = block; block = null; }
    else if (block && h.t === 'id' && intrudes(h.v, block, s.toks)) { s.intrudes = block; block = null; if (BLOCKS[h.v] && openerShape(s.toks)) { block = h.v; s.opens = h.v; } }
  };
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (block && BLOCKS[block].kind === 'verbatim') {
      // raw MATLAB until a line that is just "end;"
      if (t.t === 'id' && t.v === 'end' && isOp(toks[k + 1], ';') && (k === 0 || toks[k - 1].t === 'nl')) { cur = [t]; finish(toks[k + 1]); k++; }
      continue;
    }
    if (t.t === 'nl') {
      if (!cur.length || depth > 0) continue;
      const j = nextSig(k); if (j >= toks.length) continue;
      if (shouldSplit(cur, toks, j, kindOf(cur))) finish(null, cur[cur.length - 1].to);
      continue;
    }
    if (isOp(t, '(') || isOp(t, '[')) depth++;
    else if (isOp(t, ')') || isOp(t, ']')) depth = Math.max(0, depth - 1);
    if (isOp(t, ';')) {
      // a ; inside brackets ends the statement only in blocks, or at the end of a line (a forgotten ")")
      const lastOnLine = !toks[k + 1] || toks[k + 1].t === 'nl';
      if (depth <= 0 || block || lastOnLine) { finish(t); continue; }
    }
    cur.push(t);
  }
  if (cur.length) finish(null, null);
  return { stmts, openAtEnd: block };
}
function matchClose(s, i) {
  const open = s[i].v, close = open === '(' ? ')' : ']'; let d = 0;
  for (let k = i; k < s.length; k++) { if (isOp(s[k], open)) d++; else if (isOp(s[k], close)) { d--; if (!d) return k; } }
  return -1;
}
const openerShape = (s) => s.length === 1 || (isOp(s[1], '(') && matchClose(s, 1) === s.length - 1);
// a word that cannot appear inside the open block: its end; is missing
function intrudes(word, block, s) {
  const kind = BLOCKS[block].kind;
  if (kind === 'shocks' && SHOCK_WORDS.includes(word)) return false;
  if (kind === 'estim' && (word === 'stderr' || word === 'corr' || word === 'skew')) return false;
  if ((kind === 'model' || kind === 'assign') && topEq(s)) return false;
  if (BLOCKS[word]) return openerShape(s);
  return !!(DECLS[word] || (COMMANDS[word] && !['prior'].includes(word) && !isOp(s[1], '=')));
}
function shouldSplit(cur, toks, j, kind) {
  const prev = cur[cur.length - 1], next = toks[j];
  let j2 = j + 1; while (j2 < toks.length && toks[j2].t === 'nl') j2 = toks.length;   // only on the same line
  const next2 = toks[j2];
  if (kind === 'raw' || kind === 'tagonly') return false;
  if (prev.t === 'op' && CONT_END.has(prev.v)) return false;
  if (next.t === 'op' && CONT_START.has(next.v)) return false;
  if (kind === 'opener' || kind === 'end') return true;
  if (next.t === 'id' && next.v === 'end' && (!toks[j + 1] || isOp(toks[j + 1], ';') || toks[j + 1].t === 'nl')) return true;
  if (kind === 'expr') {
    if (!endsOperand(prev) || !startsOperand(next)) return false;
    if (isOp(next, '(')) return topEq(cur) && lineHasEq(toks, j);
    return true;
  }
  // a list (declaration, command): only when the next line plainly starts a new statement
  if (next.t === 'id' && STATEMENT.has(next.v) && next.v !== 'end') return true;
  if (next.t === 'id' && isOp(next2, '=') ) return true;
  return false;
}
const topEq = (s) => { let d = 0; for (const t of s) { if (isOp(t, '(') || isOp(t, '[')) d++; else if (isOp(t, ')') || isOp(t, ']')) d--; else if (!d && isOp(t, '=')) return true; } return false; };
function lineHasEq(toks, j) { let d = 0; for (let k = j; k < toks.length && toks[k].t !== 'nl'; k++) { const t = toks[k]; if (isOp(t, '(')) d++; else if (isOp(t, ')')) d--; else if (!d && isOp(t, '=')) return true; else if (isOp(t, ';')) break; } return false; }

// ---- the checker ---------------------------------------------------------------------------------------------
export function lintMod(source, { readFile, off = new Set() } = {}) {
  const macro = expandMacros(source, { readFile });
  const text = macro.text, toks = tokenize(text);
  const { stmts, openAtEnd } = splitStatements(toks);
  const D = [];                      // diagnostics, in expanded positions
  const diag = (from, to, severity, rule, title, message, fixes = [], extra = {}) => D.push({ from, to, severity, rule, title, message, fixes, ...extra });
  const ins = (at, s) => ({ from: at, to: at, insert: s });
  const rep = (t, s) => ({ from: t.from, to: t.to, insert: s, check: t.v });

  const syms = new Map();            // name -> { type, tex, longName, decl: token, used, ... }
  const locals = new Map();          // # name -> token
  const uses = [];                   // { name, tok, lag, signed, lagFrom, lagTo, where, stmt }
  const assignedParams = new Set(), valueHints = { load: false, native: false };
  const shockVar = new Set(), estimatedStderr = new Set();
  const equations = [], blocks = [], outline = [], commands = new Map(), externals = new Set();
  let detShocks = false, hasOptimalPolicy = false, editsModel = false, hetero = false;
  const ssm = { present: false, assigned: new Set(), temps: new Set(), opener: null };
  const initval = { present: false, assigned: new Set(), opener: null };
  const firstModel = { tok: null };
  const refs = [];                   // predetermined_variables x: must already be declared
  const unknownUses = new Map();     // name -> tokens where it is used but not declared (for "Change all n")
  const declStmts = {};
  let shockCur = null;               // the shock named by the last "var" line of a shocks block              // the first declaration statement of each kind (var, parameters …) for "Add to var"

  function declare(s, kw) {
    const type = DECLS[kw].type; let k = 1;
    if (!declStmts[kw]) declStmts[kw] = s;
    if (isOp(s.toks[1], '(')) { const e = matchClose(s.toks, 1); checkOptions(s.toks.slice(2, e < 0 ? s.toks.length : e), DECLS[kw].opts || [], kw, true); if (/heterogeneity/.test(s.toks.slice(1, e).map(t => t.v).join(''))) hetero = true; k = e < 0 ? s.toks.length : e + 1; }
    if (kw === 'var_remove' || kw === 'change_type') editsModel = true;
    for (; k < s.toks.length; k++) {
      const t = s.toks[k];
      if (t.t === 'id') {
        const it = { name: t.v, tok: t, tex: null, longName: null };
        if (s.toks[k + 1]?.t === 'tex') { it.tex = s.toks[k + 1].v.slice(1, -1); k++; }
        if (isOp(s.toks[k + 1], '(')) { const e = matchClose(s.toks, k + 1); const inner = s.toks.slice(k + 2, e < 0 ? s.toks.length : e); const ln = inner.findIndex(x => x.v === 'long_name'); if (ln >= 0 && inner[ln + 2]?.t === 'str') it.longName = inner[ln + 2].v; k = e < 0 ? s.toks.length : e; }
        if (!type) { refs.push({ ...it, kw }); continue; }
        add(it, type, kw);
      }
    }
  }
  function add(it, type, kw) {
    const old = syms.get(it.name);
    if (old) {
      if (old.type === type) diag(it.tok.from, it.tok.to, 'error', 'decl.twice', `${it.name} is declared twice`, `${it.name} is already declared (line ${lineAt(old.decl.from)}). Dynare stops on a name declared twice.`, [{ label: 'Remove this one', changes: [rep(it.tok, '')] }]);
      else diag(it.tok.from, it.tok.to, 'error', 'decl.twotypes', `${it.name} is declared as two kinds of symbol`, `${it.name} is already ${TYPE_WORD[old.type]} (line ${lineAt(old.decl.from)}); here it is declared as ${TYPE_WORD[type]}. A name can have one kind only.`);
      return;
    }
    for (const [other, o] of syms) if (other.toLowerCase() === it.name.toLowerCase() && o.type !== 'temp')
      diag(it.tok.from, it.tok.to, 'warning', 'decl.casepair', `${it.name} and ${other} differ only in capitals`, `Dynare tells capitals apart, so these are two different symbols (${other} is declared on line ${lineAt(o.decl.from)}). This is allowed, but it is almost always a slip.`);
    if (RESERVED.error.includes(it.name)) diag(it.tok.from, it.tok.to, 'error', 'decl.reserved', `${it.name} is a name Dynare uses itself`, `Choose another name: ${it.name} is used by Dynare or MATLAB and would break the run.`);
    else if (FUNCTIONS[it.name]) diag(it.tok.from, it.tok.to, 'error', 'decl.reserved', `${it.name} is a function name`, `${it.name} is one of the functions of Dynare's model language, so it cannot be a ${type === 'param' ? 'parameter' : 'variable'}. Choose another name.`);
    else if (RESERVED.warn[it.name]) diag(it.tok.from, it.tok.to, 'warning', 'decl.reserved', `${it.name} is risky as a name`, `${it.name} is ${RESERVED.warn[it.name]}. A longer name avoids confusing errors.`);
    else if (/^AUX_/i.test(it.name)) diag(it.tok.from, it.tok.to, 'error', 'decl.reserved', 'Names starting with AUX_ are Dynare’s own', 'Dynare makes auxiliary variables with these names. Choose another name.');
    syms.set(it.name, { type, tex: it.tex, longName: it.longName, decl: it.tok, kw });
  }
  const lineAt = (pos) => { const m = mapBack(macro, pos, pos + 1); const p = m ? m.from : 0; let n = 1; for (let i = 0; i < p && i < source.length; i++) if (source.charCodeAt(i) === 10) n++; return n; };
  const known = () => new Set([...syms.keys(), ...locals.keys(), ...ssm.temps]);

  function undeclared(tok, severity = 'error', why = null, extraFixes = []) {
    const name = tok.v;
    if (name.includes(MACRO_PLACEHOLDER)) return;
    const s = suggest(name, known());
    const list = unknownUses.get(name) || []; list.push(tok); unknownUses.set(name, list);
    if (s) {
      const title = s.kind === 'case' ? `${name} is not declared. Did you mean ${s.to}?` : `${name} is not declared. Did you mean ${s.to}?`;
      const msg = s.kind === 'case' ? `Dynare tells capitals apart, so ${name} and ${s.to} are two different names, and ${name} was never declared.` : `There is no ${name}, but ${s.to} is declared (${TYPE_WORD[syms.get(s.to)?.type] || 'a symbol'}).`;
      diag(tok.from, tok.to, severity, s.kind === 'case' ? 'decl.case' : 'decl.near', title, (why ? why + ' ' : '') + msg, [{ label: `Change to ${s.to}`, changes: [rep(tok, s.to)] }, ...extraFixes], { group: 'name:' + name, to2: s.to });
    } else {
      const fixes = [...extraFixes];
      for (const kw of ['var', 'varexo', 'parameters']) if (declStmts[kw] && /^[A-Za-z_]\w*$/.test(name)) fixes.push({ label: `Add to ${kw}`, changes: [ins(declEnd(declStmts[kw]), ' ' + name)] });
      diag(tok.from, tok.to, severity, 'decl.undeclared', `${name} is not declared`, (why ? why + ' ' : '') + `Declare it with var, varexo or parameters, or check the spelling.`, fixes);
    }
  }
  const declEnd = (s) => (s.end ? s.end.from : s.toks[s.toks.length - 1].to);

  // -- pass 1: declarations (anywhere, so a name used before it is declared is still known)
  for (const s of stmts) {
    const h = s.toks[0]; if (!h || s.block || h.t !== 'id') continue;
    if (DECLS[h.v]) declare(s, h.v);
    if (h.v === 'external_function') for (let k = 0; k < s.toks.length - 2; k++) if (s.toks[k].v === 'name' && isOp(s.toks[k + 1], '=') && s.toks[k + 2].t === 'id') externals.add(s.toks[k + 2].v);
  }
  for (const r of refs) if (!syms.has(r.name)) undeclared(r.tok, 'error', `${r.kw} lists ${r.name}, which is not declared.`);

  // option lists: name or name = value, separated by commas, inside ( )
  function checkOptions(inner, allowed, what, strictList = false) {
    if (!allowed || !allowed.length) return;
    let d = 0, expectName = true;
    for (let k = 0; k < inner.length; k++) {
      const t = inner[k];
      if (isOp(t, '(') || isOp(t, '[')) { d++; continue; } if (isOp(t, ')') || isOp(t, ']')) { d--; continue; }
      if (d) continue;
      if (isOp(t, ',')) { expectName = true; continue; }
      if (expectName && t.t === 'id') {
        expectName = false;
        if (allowed.includes(t.v)) continue;
        const s = suggest(t.v, allowed);
        if (s) diag(t.from, t.to, 'error', 'option.misspelt', `${what} has no option ${t.v}. Did you mean ${s.to}?`, `${t.v} is not an option of ${what}; ${s.to} is.`, [{ label: `Change to ${s.to}`, changes: [rep(t, s.to)] }]);
        else if (!ALL_OPTIONS.has(t.v) || strictList) diag(t.from, t.to, 'warning', 'option.unknown', `${t.v}: not a known option of ${what}`, `StochaTeX does not know ${t.v} as an option of ${what} in Dynare 7.1 / 7.2. Check the spelling; if it is right, switch this check off for it.`);
        continue;
      }
      expectName = false;
    }
  }

  // -- expressions: names, leads and lags, a missing * ---------------------------------------------------
  // where: model, ssm, calib, shocks, initval, other
  function scanExpr(ts, where, stmt) {
    const stack = []; let prevEnd = null;
    const star = (prevTok, at, title, message) => diag(at.from, at.to, 'error', 'star.missing', title, message, [{ label: 'Insert * (multiply)', changes: [ins(prevTok.to, '*')] }], { group: 'star' });
    for (let k = 0; k < ts.length; k++) {
      const t = ts[k];
      if (t.t === 'op') {
        if (t.v === '(' || t.v === '[') {
          if (prevEnd && t.v === '(') star(prevEnd, { from: prevEnd.from, to: t.to }, isOp(prevEnd, ')') ? 'Missing * between brackets' : 'Missing * before the bracket', `${prevEnd.v}( is not a product in Dynare: write ${prevEnd.v}*( to multiply.`);
          stack.push(t); prevEnd = null; continue;
        }
        if (t.v === ')' || t.v === ']') {
          const want = t.v === ')' ? '(' : '[';
          if (stack.length && stack[stack.length - 1].v === want) stack.pop();
          else diag(t.from, t.to, 'error', 'bracket.unbalanced', `This ${t.v} closes nothing`, `There is no open ${want} for it in this statement.`, [{ label: `Remove ${t.v}`, changes: [rep(t, '')] }]);
          prevEnd = t; continue;
        }
        prevEnd = null; continue;
      }
      if (t.t === 'num') {
        if (prevEnd) star(prevEnd, { from: prevEnd.from, to: t.to }, 'Two terms side by side', `Nothing joins ${prevEnd.v} and ${t.v}. Is a * missing?`);
        prevEnd = t; continue;
      }
      if (t.t === 'str' || t.t === 'tex') { prevEnd = t; continue; }
      if (t.t !== 'id') { prevEnd = null; continue; }
      // a name
      if (prevEnd) star(prevEnd, { from: prevEnd.from, to: t.to }, 'Two terms side by side', `Nothing joins ${prevEnd.v} and ${t.v}. Is a * missing?`);
      const nx = ts[k + 1];
      if (isOp(nx, '(')) {
        if (FUNCTIONS[t.v] || externals.has(t.v) || macro.defines.has(t.v)) {
          if (/^(EXPECTATION|expectation)$/.test(t.v)) { const e = matchClose(ts, k + 1); if (e > 0 && isOp(ts[e + 1], '(')) k = e; }
          prevEnd = null; continue;
        }
        const e = matchClose(ts, k + 1);
        const inner = e < 0 ? [] : ts.slice(k + 2, e);
        const lag = readLag(inner);
        if (lag) {
          uses.push({ name: t.v, tok: t, lag: lag.n, signed: lag.signed, lagFrom: ts[k + 1].from, lagTo: ts[e].to, where, stmt, inner });
          k = e; prevEnd = ts[e]; prevEnd = { ...ts[e], v: `${t.v}(${inner.map(x => x.v).join('')})`, from: t.from };
          continue;
        }
        // name( … ) with something other than a whole number: not a lead or lag
        const fn = suggest(t.v, Object.keys(FUNCTIONS));
        if (!syms.has(t.v) && !locals.has(t.v) && fn) {
          diag(t.from, t.to, 'error', 'func.unknown', `${t.v} is not a function. Did you mean ${fn.to}?`, `Dynare knows ${fn.to}( … ) but not ${t.v}( … ).`, [{ label: `Change to ${fn.to}`, changes: [rep(t, fn.to)] }]);
          prevEnd = null; continue;
        }
        uses.push({ name: t.v, tok: t, lag: 0, where, stmt });
        if (e >= 0) {
          const txt = inner.map(x => x.v).join('');
          diag(t.from, ts[e].to, 'error', 'star.missing', `Missing * before the bracket: ${t.v}*(…)?`,
            `Dynare reads ${t.v}( … ) as ${t.v} with a lead or lag, and then the bracket must hold a whole number such as (+1) or (-1). Here it holds ${short(txt)}, so this is almost certainly a product: write ${t.v}*(${short(txt)}).`,
            [{ label: 'Insert * (multiply)', changes: [ins(t.to, '*')] }], { group: 'star' });
        }
        prevEnd = null; continue;   // as if the * were there: the bracket is read as a product
      }
      uses.push({ name: t.v, tok: t, lag: 0, where, stmt });
      prevEnd = t;
    }
    for (const o of stack) diag(o.from, o.to, 'error', 'bracket.unbalanced', `This ${o.v} is never closed`, `Add the closing ${o.v === '(' ? ')' : ']'} before the end of the statement.`);
  }
  const short = (s) => (s.length > 24 ? s.slice(0, 22) + '…' : s);
  function readLag(inner) {
    if (inner.length === 1 && inner[0].t === 'num' && /^\d+$/.test(inner[0].v)) return { n: +inner[0].v, signed: false };
    if (inner.length === 2 && isOp(inner[0]) && (inner[0].v === '+' || inner[0].v === '-') && inner[1].t === 'num' && /^\d+$/.test(inner[1].v)) return { n: (inner[0].v === '-' ? -1 : 1) * +inner[1].v, signed: true };
    if (inner.length === 1 && inner[0].t === 'id' && inner[0].v.includes(MACRO_PLACEHOLDER)) return { n: 0, signed: true, macro: true };
    return null;
  }

  // -- pass 2: every statement ------------------------------------------------------------------------------
  let curOpener = null;
  for (let si = 0; si < stmts.length; si++) {
    const s = stmts[si]; const ts = s.toks; const h = ts[0];
    if (s.missing != null) missingSemi(s);
    else if (!s.end && !s.empty && h && si === stmts.length - 1 && !(s.block && BLOCKS[s.block].kind === 'verbatim')) {
      const last = ts[ts.length - 1];
      diag(last.from, last.to, 'error', 'semi.missing', 'Missing ; at the end of the file', 'The last statement has no ; so Dynare stops.', [{ label: 'Add ;', changes: [ins(last.to, ';')] }], { group: 'semi', anchor: last.to });
    }
    if (s.intrudes) {
      const op = curOpener; const lineStart = lineStartOf(ts[0].from);
      diag(op.from, op.to, 'error', 'block.noend', `The ${s.intrudes} block has no end;`, `Every block ends with end; Here ${h.v} on line ${lineAt(ts[0].from)} starts while ${s.intrudes} is still open.`, [{ label: `Add end; before line ${lineAt(ts[0].from)}`, changes: [ins(lineStart, 'end;\n')] }]);
    }
    if (s.empty || !h) continue;
    if (s.opens) { curOpener = h; openBlock(s); continue; }
    if (s.closes) { const b = blocks[blocks.length - 1]; if (b) b.to = (s.end || h).to; continue; }
    if (!s.block || s.intrudes) topLevel(s);
    else inBlock(s, s.block);
  }
  if (openAtEnd) diag(curOpener.from, curOpener.to, 'error', 'block.noend', `The ${openAtEnd} block has no end;`, 'The file ends while this block is still open. Add end; after its last line.', [{ label: 'Add end; at the end of the file', changes: [ins(text.length, (text.endsWith('\n') ? '' : '\n') + 'end;\n')] }]);

  function lineStartOf(pos) { let p = pos; while (p > 0 && text[p - 1] !== '\n') p--; return p; }
  function missingSemi(s) {
    const h = s.toks[0], at = s.missing, last = s.toks[s.toks.length - 1];
    const what = s.opens ? `${h.v} needs a ; right after it.` : (s.block && BLOCKS[s.block].kind === 'model') ? 'This equation has no ; at its end, so Dynare would read it together with the next line.'
      : DECLS[h.v] ? `This ${h.v} line has no ; at its end, so the next line would be read as part of it.` : 'This line has no ; at its end, so Dynare would read it together with the next line.';
    diag(last.from, last.to, 'error', 'semi.missing', 'Missing ; at the end of this line', what, [{ label: 'Add ;', changes: [ins(at, ';')] }], { group: 'semi', anchor: at });
  }
  function openBlock(s) {
    const h = s.toks[0], b = BLOCKS[h.v];
    blocks.push({ name: h.v, kind: b.kind, from: h.from, to: text.length });
    outline.push({ kind: 'block', label: h.v, from: h.from });
    if (isOp(s.toks[1], '(')) {
      const inner = s.toks.slice(2, s.toks.length - 1);
      checkOptions(inner, b.opts || [], h.v, true);
      if (inner.some(t => t.v === 'heterogeneity')) hetero = true;
    }
    if (h.v === 'model' && !firstModel.tok) firstModel.tok = h;
    if (h.v === 'model_replace') editsModel = true;
    if (h.v === 'steady_state_model') { ssm.present = true; ssm.opener = h; }
    if (h.v === 'initval') { initval.present = true; initval.opener = h; }
  }

  function topLevel(s) {
    const ts = s.toks, h = ts[0];
    if (h.t !== 'id') return;
    if (h.v === 'end' && ts.length === 1) { diag(h.from, h.to, 'error', 'block.strayend', 'end; with no block to close', 'This end; does not close any block (model, initval, shocks …). Remove it, or check the block above for an end; too many.', [{ label: 'Remove end;', changes: [rep(h, ''), ...(s.end ? [{ from: s.end.from, to: s.end.to, insert: '' }] : [])] }]); return; }
    if (DECLS[h.v]) { outline.push({ kind: 'decl', label: h.v, from: h.from }); return; }
    if (REMOVED[h.v] !== undefined) { const by = REMOVED[h.v]; diag(h.from, h.to, 'error', 'cmd.removed', `${h.v} was removed in Dynare 7`, `Dynare 7.0 no longer has ${h.v}.` + (by ? ` Use ${by} instead.` : ''), by && /^\w+$/.test(by) ? [{ label: `Change to ${by}`, changes: [rep(h, by)] }] : []); return; }
    if (COMMANDS[h.v] && !isOp(ts[1], '=') && !isOp(ts[1], '.')) {
      const c = COMMANDS[h.v]; commands.set(h.v, (commands.get(h.v) || 0) + 1);
      outline.push({ kind: 'cmd', label: h.v, from: h.from });
      if (/^(ramsey_model|ramsey_policy|discretionary_policy|planner_objective|osr)$/.test(h.v)) hasOptimalPolicy = true;
      if (/^(load_params_and_steady_state)$/.test(h.v)) valueHints.load = true;
      if (h.v === 'model_remove') editsModel = true;
      if (h.v === 'external_function') return;
      if (c.expr) { scanExpr(ts.slice(1), 'other', s); return; }
      let k = 1;
      if (isOp(ts[1], '(')) { const e = matchClose(ts, 1); if (e < 0) { diag(ts[1].from, ts[1].to, 'error', 'bracket.unbalanced', 'The options bracket is never closed', `Close the ( of ${h.v}( … ).`); return; } checkOptions(ts.slice(2, e), Object.keys(c.opts || {}), h.v); k = e + 1; }
      if (h.v === 'prior') return;
      for (; k < ts.length; k++) {
        const t = ts[k];
        if (t.t !== 'id') continue;
        if (!syms.has(t.v)) { if (c.list || h.v === 'varobs') undeclared(t, 'error', `${h.v} lists ${t.v}, which is not declared.`); continue; }
        if (c.list === 'endo' && syms.get(t.v).type !== 'endo') diag(t.from, t.to, 'warning', 'cmd.notendo', `${t.v} is not an endogenous variable`, `${h.v} lists variables declared with var; ${t.v} is ${TYPE_WORD[syms.get(t.v).type]}.`);
        syms.get(t.v).listed = true;
      }
      return;
    }
    // NAME = value;  (a parameter value)
    if (isOp(ts[1], '=')) {
      const sy = syms.get(h.v);
      if (!sy) undeclared(h, 'error', 'Only parameters get values outside the blocks.');
      else if (sy.type !== 'param') diag(h.from, h.to, 'error', 'calib.notparam', `${h.v} is not a parameter`, `${h.v} is ${TYPE_WORD[sy.type]}. Values outside the blocks are for parameters; starting values of variables go in initval.`);
      else assignedParams.add(h.v);
      scanExpr(ts.slice(2), 'calib', s);
      if (/set_param_value|M_\.params/.test(ts.map(t => t.v).join(''))) valueHints.native = true;
      return;
    }
    // anything else is passed to MATLAB as it is; only a misspelt Dynare command is worth a word
    if (h.v === 'set_param_value' || /M_/.test(h.v)) { valueHints.native = true; return; }
    if (ts.length >= 1 && !isOp(ts[1], '.') && !isOp(ts[1], '=') && h.v.length >= 5) {
      const sgs = suggest(h.v, [...Object.keys(COMMANDS), ...Object.keys(BLOCKS), ...Object.keys(DECLS)]);
      if (sgs) diag(h.from, h.to, 'error', 'cmd.misspelt', `${h.v} is not a Dynare command. Did you mean ${sgs.to}?`, `Dynare would pass ${h.v} to MATLAB as code, and MATLAB would stop on it.`, [{ label: `Change to ${sgs.to}`, changes: [rep(h, sgs.to)] }]);
    }
  }

  function inBlock(s, block) {
    const ts = s.toks, kind = BLOCKS[block].kind;
    if (kind === 'model') return modelStmt(s, block);
    if (kind === 'shocks') return shocksStmt(s, block);
    if (kind === 'estim') return estimStmt(s, block);
    if (kind === 'assign') return assignStmt(s, block);
    // other blocks: names must exist, nothing more
    for (const t of ts) if (t.t === 'id' && !syms.has(t.v) && !FUNCTIONS[t.v] && suggest(t.v, known())?.kind === 'case') undeclared(t, 'warning');
  }

  function modelStmt(s, block) {
    let ts = s.toks, k = 0, name = null, tagTok = null;
    if (isOp(ts[0], '[')) {
      const e = matchClose(ts, 0); if (e < 0) { diag(ts[0].from, ts[0].to, 'error', 'bracket.unbalanced', 'The equation tag is never closed', 'Close the tag with ].'); return; }
      const tag = ts.slice(1, e); const ni = tag.findIndex(t => t.v === 'name'); if (ni >= 0 && isOp(tag[ni + 1], '=') && tag[ni + 2]?.t === 'str') { name = tag[ni + 2].v; tagTok = tag[ni + 2]; }
      if (tag.some(t => t.v === 'mcp')) {}
      k = e + 1; ts = ts.slice(k);
    }
    if (!ts.length) return;
    if (isOp(ts[0], '#')) {
      const nm = ts[1];
      if (nm?.t === 'id') {
        if (syms.has(nm.v) && syms.get(nm.v).type !== 'local') diag(nm.from, nm.to, 'error', 'local.clash', `${nm.v} is already ${TYPE_WORD[syms.get(nm.v).type]}`, 'A model-local variable (#) needs a name of its own.');
        locals.set(nm.v, nm);
      }
      if (!isOp(ts[2], '=')) diag(ts[0].from, (ts[1] || ts[0]).to, 'error', 'local.noeq', 'A # line needs =', 'Write # name = expression;');
      scanExpr(ts.slice(3), 'model', s);
      return;
    }
    // the equation
    let eqs = 0, d = 0, cut = ts.length;
    for (let j = 0; j < ts.length; j++) { const t = ts[j]; if (isOp(t, '(') || isOp(t, '[')) d++; else if (isOp(t, ')') || isOp(t, ']')) d--; else if (!d && isOp(t, '=')) { eqs++; if (eqs === 2) diag(t.from, t.to, 'error', 'eq.twoequals', 'Two = in one equation', 'An equation has one =. A ; is probably missing between two equations, or one = should be another sign.'); } else if (!d && (t.v === '⟂' || t.v === '_|_')) cut = j; }
    scanExpr(ts.slice(0, cut), 'model', s);
    if (cut < ts.length) scanExpr(ts.slice(cut + 1), 'model', s);
    const from = s.toks[0].from, to = ts[ts.length - 1].to;
    if (!eqs) diag(from, to, 'info', 'eq.noequals', 'No = in this equation', 'Dynare reads an equation without = as “… = 0”. That is fine if it is what you meant.');
    const norm = ts.map(t => t.v).join('');
    equations.push({ from, to, name, tagTok, norm, block, line: lineAt(from), first: ts.find(t => t.t === 'id')?.v || '' });
    outline.push({ kind: 'eq', label: name, from: ts[0].from, eq: true });
  }

  function assignStmt(s, block) {
    const ts = s.toks;
    if (block === 'steady_state_model') {
      // [a, b] = f(…);  or  name = expression;
      let lhs = [], k = 0;
      if (isOp(ts[0], '[')) { const e = matchClose(ts, 0); lhs = ts.slice(1, e).filter(t => t.t === 'id'); k = e + 1; }
      else if (ts[0].t === 'id') { lhs = [ts[0]]; k = 1; }
      if (!isOp(ts[k], '=')) { diag(ts[0].from, ts[ts.length - 1].to, 'error', 'assign.noeq', 'This line needs =', 'Each line of steady_state_model is name = expression;'); return; }
      scanExpr(ts.slice(k + 1), 'ssm', s);
      for (const t of lhs) {
        const sy = syms.get(t.v);
        if (sy) { if (sy.type === 'endo') ssm.assigned.add(t.v); else if (sy.type === 'param') assignedParams.add(t.v); continue; }
        const sg = suggest(t.v, syms.keys());
        if (sg && !ssm.temps.has(t.v)) diag(t.from, t.to, 'warning', sg.kind === 'case' ? 'decl.case' : 'decl.near', `${t.v} is not declared. Did you mean ${sg.to}?`, `In steady_state_model an undeclared name becomes a temporary helper, so this line does not set ${sg.to}${sg.kind === 'case' ? ' (Dynare tells capitals apart)' : ''}.`, [{ label: `Change to ${sg.to}`, changes: [rep(t, sg.to)] }], { group: 'name:' + t.v });
        ssm.temps.add(t.v);
      }
      return;
    }
    // initval, endval, histval, and blocks like observation_trends: NAME = value;  histval: NAME(-1) = value;
    const h = ts[0]; let k = 1;
    if (h.t !== 'id') return;
    if (isOp(ts[1], '(')) { const e = matchClose(ts, 1); k = e + 1; }
    if (!isOp(ts[k], '=')) { diag(h.from, ts[ts.length - 1].to, 'error', 'assign.noeq', 'This line needs =', `Each line of ${block} is name = value;`); return; }
    const sy = syms.get(h.v);
    if (!sy) undeclared(h, 'error', `${block} sets ${h.v}, which is not declared.`);
    else if (block === 'initval' || block === 'endval' || block === 'histval') {
      if (sy.type === 'param') diag(h.from, h.to, 'warning', 'initval.param', `${h.v} is a parameter`, `${block} is for variables; give parameters their values outside the blocks (${h.v} = …;).`);
      else if (block === 'initval' && sy.type === 'endo') initval.assigned.add(h.v);
    }
    scanExpr(ts.slice(k + 1), 'initval', s);
  }

  function shocksStmt(s, block) {
    const ts = s.toks, h = ts[0];
    const check = (t) => {
      if (t.t !== 'id') return;
      const sy = syms.get(t.v);
      if (!sy) return undeclared(t, 'error', `${block} names ${t.v}, which is not declared.`);
      if (sy.type === 'param' || sy.type === 'local') diag(t.from, t.to, 'error', 'shocks.notshock', `${t.v} is not a shock`, `${t.v} is ${TYPE_WORD[sy.type]}. A shocks block takes shocks declared with varexo (or observed variables, for measurement errors).`);
      if (sy.type === 'endo') sy.measurement = true;
    };
    if (h.t !== 'id') return;
    if (h.v === 'var' || h.v === 'corr') {
      let k = 1; const names = [];
      while (k < ts.length && !isOp(ts[k], '=')) { if (ts[k].t === 'id') names.push(ts[k]); k++; }
      names.forEach(check);
      if (h.v === 'var') { shockCur = names[0]?.v || null; if (isOp(ts[k], '=') && names.length === 1) shockVar.add(shockCur); }
      if (k < ts.length) scanExpr(ts.slice(k + 1), 'shocks', s);
      return;
    }
    if (h.v === 'stderr' || h.v === 'skew') { if (h.v === 'stderr' && shockCur) shockVar.add(shockCur); scanExpr(ts.slice(1), 'shocks', s); return; }
    if (h.v === 'periods' || h.v === 'values' || h.v === 'learnt_in' || h.v === 'add' || h.v === 'multiply') { detShocks = true; if (h.v === 'values') scanExpr(ts.slice(1).filter(t => !isOp(t, '[') && !isOp(t, ']')), 'shocks', s); return; }
    if (h.v === 'scales') return;
    const sg = suggest(h.v, SHOCK_WORDS);
    diag(h.from, h.to, 'error', 'shocks.word', `${h.v} is not understood in a ${block} block` + (sg ? `. Did you mean ${sg.to}?` : ''), `A ${block} block has lines starting with ${SHOCK_WORDS.slice(0, 5).join(', ')} …`, sg ? [{ label: `Change to ${sg.to}`, changes: [rep(h, sg.to)] }] : []);
  }

  function estimStmt(s, block) {
    const ts = s.toks, h = ts[0];
    let k = 0;
    if (h.v === 'stderr' || h.v === 'skew') {
      const t = ts[1]; if (t?.t === 'id') { const sy = syms.get(t.v); if (!sy) undeclared(t, 'error', `${block} names ${t.v}, which is not declared.`); else if (sy.type !== 'exo' && sy.type !== 'endo') diag(t.from, t.to, 'error', 'estim.notshock', `${t.v} has no standard error`, `stderr is for shocks (varexo) and observed variables; ${t.v} is ${TYPE_WORD[sy.type]}.`); else estimatedStderr.add(t.v); }
      k = 2;
    } else if (h.v === 'corr') {
      for (const t of [ts[1], ts[3]]) if (t?.t === 'id' && !syms.has(t.v)) undeclared(t, 'error');
      k = 4;
    } else if (h.t === 'id') {
      const sy = syms.get(h.v);
      if (!sy) undeclared(h, 'error', `${block} names ${h.v}, which is not declared.`);
      else if (sy.type !== 'param') diag(h.from, h.to, 'error', 'estim.notparam', `${h.v} is not a parameter`, `${h.v} is ${TYPE_WORD[sy.type]}. To estimate the size of a shock, write stderr ${h.v}, …`, sy.type === 'exo' ? [{ label: `Change to stderr ${h.v}`, changes: [ins(h.from, 'stderr ')] }] : []);
      else assignedParams.add(h.v);
      k = 1;
    }
    const rest = ts.slice(k);
    rest.forEach((t, j) => {
      if (t.t !== 'id') return;
      if (PRIORS.includes(t.v) || FUNCTIONS[t.v] || /^(Inf|inf|NaN|nan)$/.test(t.v)) return;
      const bare = /^(beta|gamma|normal|uniform|inv_gamma[12]?|weibull)$/.test(t.v) && !syms.has(t.v) && isOp(rest[j - 1], ',');
      if (/_pdf$/.test(t.v) || bare) {
        const sg = PRIORS.includes(t.v + '_pdf') ? { to: t.v + '_pdf' } : suggest(t.v, PRIORS);
        diag(t.from, t.to, 'error', 'estim.prior', `${t.v} is not a prior shape` + (sg ? `. Did you mean ${sg.to}?` : ''), `Prior shapes are ${PRIORS.join(', ')}.`, sg ? [{ label: `Change to ${sg.to}`, changes: [rep(t, sg.to)] }] : []);
        return;
      }
      if (!syms.has(t.v) && !locals.has(t.v) && suggest(t.v, known())) undeclared(t, 'error');
    });
  }

  // -- pass 3: uses ------------------------------------------------------------------------------------------
  const inModel = new Map();        // name -> { lags:Set, toks: [] }
  const usedAnywhere = new Set();
  for (const u of uses) {
    const sy = syms.get(u.name), loc = locals.has(u.name);
    usedAnywhere.add(u.name);
    if (u.where === 'model') { const r = inModel.get(u.name) || { lags: new Set(), toks: [], stmts: new Set() }; r.lags.add(u.lag); r.toks.push(u.tok); if (u.stmt) r.stmts.add(u.stmt); inModel.set(u.name, r); }
    if (!sy && !loc) {
      if (u.where === 'ssm' && ssm.temps.has(u.name)) continue;
      if (u.where === 'calib' || u.where === 'shocks' || u.where === 'initval') {
        const sg = suggest(u.name, known());
        if (sg) undeclared(u.tok, 'error'); else if (!FUNCTIONS[u.name] && !externals.has(u.name)) diag(u.tok.from, u.tok.to, 'warning', 'decl.undeclared', `${u.name} is not declared`, 'Dynare only knows declared parameters and variables here. Check the spelling, or declare it.');
        continue;
      }
      undeclared(u.tok, 'error');
      continue;
    }
    if (u.lagFrom == null) continue;
    // a lead or lag: who may have one
    const type = loc ? 'local' : sy.type;
    if (type === 'param') {
      const fixes = [{ label: 'Insert * (multiply)', changes: [ins(u.tok.to, '*')] }];
      if (u.signed) fixes.push({ label: `Remove (${u.inner.map(x => x.v).join('')})`, changes: [{ from: u.lagFrom, to: u.lagTo, insert: '' }] });
      diag(u.tok.from, u.lagTo, 'error', u.signed ? 'lag.param' : 'star.missing', u.signed ? `${u.name} is a parameter: it cannot have a lead or lag` : `${u.name} is a parameter: ${u.name}*(…)?`,
        u.signed ? `Parameters do not change over time, so ${u.name}(${u.inner.map(x => x.v).join('')}) stops Dynare. Remove the date, or insert * if you meant a product.` : `Dynare reads ${u.name}(${u.inner[0].v}) as a lead, but ${u.name} is a parameter and cannot have one. To multiply, write ${u.name}*(${u.inner[0].v}).`,
        fixes, u.signed ? {} : { group: 'star' });
      continue;
    }
    if (!u.signed && !u.macro && (type === 'endo' || type === 'exo' || type === 'exo_det')) {
      const n = u.inner[0].v;
      diag(u.tok.from, u.lagTo, 'info', 'star.question', `${u.name}(${n}): a lead or a product?`,
        `Dynare reads ${u.name}(${n}) as ${u.name} at t+${n}. If that is what you meant, writing (+${n}) makes it clear; if you meant to multiply, a * is missing.`,
        [{ label: `It is a lead: ${u.name}(+${n})`, changes: [{ from: u.inner[0].from, to: u.inner[0].to, insert: '+' + n }] }, { label: `It is a product: ${u.name}*(${n})`, changes: [ins(u.tok.to, '*')] }]);
    }
    if ((type === 'exo' || type === 'exo_det') && u.lag > 0 && u.where === 'model')
      diag(u.tok.from, u.lagTo, 'warning', 'exo.lead', `A shock with a lead: ${u.name}(${u.lag > 0 ? '+' : ''}${u.lag})`, `Shocks usually enter at t. A lead on ${u.name} means it is known ${u.lag} period${u.lag > 1 ? 's' : ''} ahead; check that this is meant.`);
    if (u.where !== 'model' && u.where !== 'other' && !(u.where === 'initval' && u.stmt.block === 'histval') && u.lag !== 0)
      diag(u.tok.from, u.lagTo, 'warning', 'lag.outside', 'A lead or lag outside the model', `Only the model block has dates; here ${u.name}(${u.inner.map(x => x.v).join('')}) is probably a product: insert *.`, [{ label: 'Insert * (multiply)', changes: [ins(u.tok.to, '*')] }]);
  }
  // "Change all n" on each wrong name used more than once
  for (const dd of D) if (dd.group && dd.group.startsWith('name:') && dd.to2) {
    const list = unknownUses.get(dd.group.slice(5)) || [];
    if (list.length > 1 && !dd.fixes.some(f => f.all)) dd.fixes.splice(1, 0, { label: `Change all ${list.length} to ${dd.to2}`, all: true, changes: list.map(t => rep(t, dd.to2)) });
  }
  // steady_state_model: order of definitions and variables left out
  if (ssm.present) {
    const seen = new Set();
    for (const s of stmts) {
      if (s.block !== 'steady_state_model' || !s.toks.length || s.opens || s.closes) continue;
      let k = 0, lhs = [];
      if (isOp(s.toks[0], '[')) { const e = matchClose(s.toks, 0); lhs = s.toks.slice(1, e).filter(t => t.t === 'id').map(t => t.v); k = e + 1; } else { lhs = [s.toks[0].v]; k = 1; }
      for (const t of s.toks.slice(k + 1)) if (t.t === 'id' && syms.get(t.v)?.type === 'endo' && ssm.assigned.has(t.v) && !seen.has(t.v) && !isOp(s.toks[s.toks.indexOf(t) + 1], '('))
        diag(t.from, t.to, 'warning', 'ssm.order', `${t.v} is used before it is set`, `steady_state_model runs line by line, and ${t.v} is only set further down. Move its line above this one.`);
      for (const n of lhs) seen.add(n);
    }
    const missing = [...syms].filter(([n, v]) => v.type === 'endo' && !ssm.assigned.has(n)).map(([n]) => n);
    if (missing.length && !macro.unresolved) diag(ssm.opener.from, ssm.opener.to, 'warning', 'ssm.missing', `steady_state_model leaves out ${plural(missing.length, 'variable')}`, `Not set here: ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ' …' : ''}. Dynare needs every endogenous variable in steady_state_model.`);
  }

  // -- whole-file checks -------------------------------------------------------------------------------------
  const endo = [...syms].filter(([, v]) => v.type === 'endo').map(([n]) => n);
  const exo = [...syms].filter(([, v]) => v.type === 'exo').map(([n]) => n);
  const params = [...syms].filter(([, v]) => v.type === 'param').map(([n]) => n);
  const nEq = equations.filter(e => e.block === 'model').length;
  const stochastic = ['stoch_simul', 'estimation', 'osr', 'ramsey_policy', 'discretionary_policy', 'identification', 'method_of_moments'].some(c => commands.has(c));
  if (firstModel.tok && endo.length) {
    const skip = macro.uncertain ? 'the model uses macro loops or @#if that StochaTeX cannot work out' : hasOptimalPolicy ? 'optimal policy (Ramsey, discretion, osr) changes the count' : editsModel ? 'the file removes or replaces equations or variables' : hetero ? 'the model has heterogeneity' : null;
    if (skip) { if (nEq !== endo.length) diag(firstModel.tok.from, firstModel.tok.to, 'info', 'count.skipped', `${plural(nEq, 'equation')}, ${plural(endo.length, 'endogenous variable')}`, `Not checked: ${skip}.`); }
    else if (nEq !== endo.length) {
      const notIn = endo.filter(n => !inModel.has(n));
      diag(firstModel.tok.from, firstModel.tok.to, 'error', 'count.mismatch', `${plural(nEq, 'equation')} but ${plural(endo.length, 'endogenous variable')}`,
        `Dynare needs as many model equations as variables declared with var. ` + (nEq < endo.length ? `${endo.length - nEq} equation${endo.length - nEq > 1 ? 's are' : ' is'} missing, or a variable should not be in var.` : `There ${nEq - endo.length > 1 ? 'are' : 'is'} ${nEq - endo.length} equation${nEq - endo.length > 1 ? 's' : ''} too many, or a variable is missing from var.`) + (notIn.length ? ` In no equation: ${notIn.slice(0, 10).join(', ')}.` : ''));
    }
  }
  if (!macro.unresolved) {
    for (const [n, v] of syms) {
      const t = v.decl;
      if ((v.type === 'endo' || v.type === 'exo') && firstModel.tok && !inModel.has(n) && !(v.type === 'endo' && v.measurement))
        diag(t.from, t.to, 'warning', 'unused', `${n} is declared but not in the model`, `${n} is ${TYPE_WORD[v.type]} that no model equation uses.` + (v.type === 'endo' ? ' This also upsets the count of equations.' : ''), [{ label: `Remove ${n} from ${v.kw}`, changes: [rep(t, '')] }]);
      if (v.type === 'param' && !usedAnywhere.has(n) && !assignedParams.has(n) && !hasOptimalPolicy)
        diag(t.from, t.to, 'warning', 'unused', `${n} is declared but never used`, `No equation or value uses the parameter ${n}.`, [{ label: `Remove ${n} from parameters`, changes: [rep(t, '')] }]);
      if (v.type === 'param' && (inModel.has(n) || usedAnywhere.has(n)) && !assignedParams.has(n) && !valueHints.load && !valueHints.native)
        diag(t.from, t.to, 'warning', 'param.novalue', `${n} has no value`, `The parameter ${n} is used but never given a value (${n} = …;), nor estimated. Dynare would use NaN.`, [{ label: `Add a line for its value`, changes: [ins(afterDecls(), `${n} = NaN;  // give ${n} its value\n`)] }]);
      if (v.type === 'exo' && inModel.has(n) && stochastic && !shockVar.has(n) && !estimatedStderr.has(n) && !detShocks)
        diag(t.from, t.to, 'warning', 'shock.novariance', `${n} has no variance`, `${n} is not in any shocks block (var ${n}; stderr …;), so its variance is zero and it does nothing in stoch_simul or estimation.`);
      if (v.type === 'endo' && inModel.has(n) && ![...inModel.get(n).lags].includes(0))
        diag(t.from, t.to, 'warning', 'endo.nodate', `${n} never appears at date t`, `In the model ${n} only appears with a lead or lag (${[...inModel.get(n).lags].map(x => (x > 0 ? '+' : '') + x).join(', ')}). Check the timing.`);
    }
    if (initval.present && (commands.has('steady') || commands.has('check')) && !ssm.present) {
      const miss = endo.filter(n => !initval.assigned.has(n));
      if (miss.length) diag(initval.opener.from, initval.opener.to, 'info', 'initval.missing', `initval leaves out ${plural(miss.length, 'variable')}`, `Starting at 0: ${miss.slice(0, 12).join(', ')}${miss.length > 12 ? ' …' : ''}. steady may not find the steady state from there.`);
    }
  }
  // equations: the same twice, the same name twice
  const byNorm = new Map(), byName = new Map();
  for (const e of equations) {
    if (byNorm.has(e.norm)) diag(e.from, e.to, 'warning', 'eq.duplicate', 'The same equation twice', `This equation is the same as the one on line ${byNorm.get(e.norm).line}.`); else byNorm.set(e.norm, e);
    if (e.name) { if (byName.has(e.name)) diag(e.tagTok.from, e.tagTok.to, 'warning', 'eq.dupname', `Two equations named ${e.name}`, `The equation on line ${byName.get(e.name).line} has the same name. Names should be unique.`); else byName.set(e.name, e); }
  }
  function afterDecls() { let at = 0; for (const s of stmts) if (!s.block && s.toks[0] && DECLS[s.toks[0].v] && s.end) at = Math.max(at, s.end.to); const nl = text.indexOf('\n', at); return nl < 0 ? text.length : nl + 1; }

  // macro errors are already in file positions
  const out = [];
  const seen = new Set();
  for (const dd of D) {
    if (off.has(dd.rule)) continue;
    const m = mapBack(macro, dd.from, dd.to); if (!m) continue;
    const fixes = [];
    for (const f of dd.fixes) {
      const ch = []; let ok = true;
      for (const c of f.changes) {
        const r = c.from === c.to ? (macro.inc[c.from] ? null : { from: macro.map[c.from], to: macro.map[c.from] }) : mapBack(macro, c.from, c.to);
        if (!r || (c.check != null && source.slice(r.from, r.to) !== c.check)) { ok = false; break; }
        ch.push({ from: r.from, to: r.to, insert: c.insert });
      }
      if (ok) fixes.push({ label: f.label, changes: ch, all: f.all });
    }
    const key = `${dd.rule}|${m.from}|${m.to}|${dd.title}`; if (seen.has(key)) continue; seen.add(key);
    out.push({ ...dd, from: m.from, to: m.to, fixes, anchor: dd.anchor != null ? (macro.inc[dd.anchor] ? m.to : macro.map[Math.min(dd.anchor, macro.map.length - 1)]) : undefined });
  }
  for (const e of macro.errors) if (!off.has(e.rule)) out.push({ severity: 'error', fixes: [], ...e });

  // ---- descriptions and numbers -----------------------------------------------------------------------------
  // "C   // consumption   1": the comment on the line of a declared name (alone on its line) is its description,
  // and a whole number at its end is the user's own number. The notepad counts each kind itself, in the order of
  // declaration (Dynare's own order), and says when a typed number does not match.
  const lineOfPos = (pos) => { const a = source.lastIndexOf('\n', pos - 1) + 1; let b = source.indexOf('\n', pos); if (b < 0) b = source.length; return { from: a, to: b, text: source.slice(a, b) }; };
  const commentIn = (ln, after = 0) => {   // a // or % comment on the line, outside quotes
    const t = ln.text; let q = null;
    for (let i = after; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === q) q = null; continue; }
      if (c === "'" || c === '"') { q = c; continue; }
      if (c === '%' || (c === '/' && t[i + 1] === '/')) {
        let k = i + (c === '%' ? 1 : 2); while (t[k] === '/' || t[k] === '%') k++;
        const raw = t.slice(k), body = raw.trim(), lead = k + (raw.length - raw.trimStart().length);
        const m = /^(.*?)[\s\t]+(\d+)\s*$/.exec(body) || /^()(\d+)\s*$/.exec(body);
        const desc = (m ? m[1] : body).trim();
        const numAt = m ? lead + body.lastIndexOf(m[2]) : -1;
        return { from: ln.from + i, to: ln.to, markTo: ln.from + k, desc: desc || null, descFrom: ln.from + lead, descTo: ln.from + lead + desc.length, num: m ? +m[2] : null, numFrom: m ? ln.from + numAt : -1, numTo: m ? ln.from + numAt + m[2].length : -1 };
      }
    }
    return null;
  };
  const KIND_WORD = { endo: 'variable', exo: 'shock', exo_det: 'deterministic shock', param: 'parameter', trend: 'trend', local: '# local' };
  const counters = {}, totals = {};
  for (const [, v] of syms) totals[v.type] = (totals[v.type] || 0) + 1;
  const declLines = new Map();     // line start -> declared names on it
  for (const [n, v] of syms) { const m = mapBack(macro, v.decl.from, v.decl.to); if (!m) continue; const ln = lineOfPos(m.from); const l = declLines.get(ln.from) || []; l.push(n); declLines.set(ln.from, l); }
  const symbols = new Map(), labels = [], mismatched = [];
  for (const [n, v] of syms) {
    const m = mapBack(macro, v.decl.from, v.decl.to);
    counters[v.type] = (counters[v.type] || 0) + 1;
    const number = counters[v.type];
    const info = { type: v.type, tex: v.tex, longName: v.longName, decl: m, number, of: totals[v.type], kindWord: KIND_WORD[v.type] || v.type, desc: v.longName || null, eqs: inModel.get(n)?.stmts.size || 0, alone: false, lineEnd: null };
    if (m) {
      const ln = lineOfPos(m.from), alone = (declLines.get(ln.from) || []).length === 1;
      info.lineEnd = ln.to; info.alone = alone;
      if (alone) {
        const c = commentIn(ln, m.to - ln.from);
        if (c) { info.comment = c; if (!info.desc) info.desc = c.desc; if (c.num != null && c.num !== number) mismatched.push({ n, c, number }); }
        labels.push({ at: ln.to, text: `${info.kindWord} ${number}`, bad: !!(c && c.num != null && c.num !== number), comment: c, name: n });
      }
    }
    symbols.set(n, info);
  }
  for (const [n, t] of locals) { const m = mapBack(macro, t.from, t.to); symbols.set(n, { type: 'local', decl: m, kindWord: '# local', eqs: inModel.get(n)?.stmts.size || 0 }); }
  if (mismatched.length && !off.has('desc.number')) {
    const all = mismatched.map(x => ({ from: x.c.numFrom, to: x.c.numTo, insert: String(x.number) }));
    for (const x of mismatched) out.push({ from: x.c.numFrom, to: x.c.numTo, severity: 'info', rule: 'desc.number', title: `${x.n} is ${KIND_WORD[syms.get(x.n).type]} ${x.number}, not ${x.c.num}`,
      message: `The comment numbers ${x.n} as ${x.c.num}, but it is ${KIND_WORD[syms.get(x.n).type]} number ${x.number} in the order of the declarations (Dynare's order).`,
      fixes: [{ label: `Change to ${x.number}`, changes: [{ from: x.c.numFrom, to: x.c.numTo, insert: String(x.number) }] }, ...(all.length > 1 ? [{ label: `Renumber all ${all.length}`, changes: all, all: true }] : [])], group: 'renumber' });
  }
  // equations: numbered in the model block's order (as in Dynare's messages, e.g. resid), with their name
  const eqInfo = [];
  { let k = 0; const byFrom = new Map();
    for (const e of equations) {
      if (e.block !== 'model') continue; k++;
      const m = mapBack(macro, e.from, e.to); if (!m) continue;
      const g = byFrom.get(m.from); if (g) { g.last = k; continue; }   // the same line, repeated by an @#for loop
      const first = lineOfPos(m.from), last = lineOfPos(Math.max(m.from, m.to - 1));
      let desc = e.name || null, descFrom = 'tag', descRange = null;
      if (desc && e.tagTok) { const tr = mapBack(macro, e.tagTok.from, e.tagTok.to); if (tr) descRange = { from: tr.from + 1, to: tr.to - 1 }; }
      if (!desc) { const tail = commentIn(last); if (tail && tail.desc) { desc = tail.desc; descFrom = 'comment'; descRange = { from: tail.descFrom, to: tail.descTo }; } }
      if (!desc && first.from > 0) { const above = lineOfPos(first.from - 1); const c = /^\s*(\/\/|%)/.test(above.text) ? commentIn(above) : null; if (c && c.desc) { desc = c.desc.replace(/^[-=*#\s]+|[-=*#\s]+$/g, ''); descFrom = 'above'; descRange = { from: c.descFrom, to: c.descTo }; } }
      // where a new description would go: a comment at the end of the equation's last line
      const tailNow = commentIn(last);
      const item = { n: k, last: k, from: m.from, to: m.to, lineEnd: last.to, desc, descFrom, descRange, addAt: tailNow ? null : last.to };
      byFrom.set(m.from, item); eqInfo.push(item);
    }
  }
  out.sort((a, b) => a.from - b.from || (a.severity === 'error' ? -1 : 1));

  // ---- sections: the file as blocks (cards) ----------------------------------------------------------------------
  // Each Dynare block is a card; declarations, parameter values and commands between blocks are grouped in cards of
  // their own. Comment lines right above a card (no blank line between) belong to it, and the last one is its title.
  const header = parseHeader(source);
  const sections = [];
  { let curSec = null;
    const push = (kind, name, fromT, toT) => {
      const a = mapBack(macro, fromT.from, fromT.to), b = mapBack(macro, toT.from, toT.to);
      if (!a || !b) return;
      const from = lineOfPos(a.from).from, to = lineOfPos(Math.max(a.from, b.to - 1)).to;
      const prev = sections[sections.length - 1];
      if (prev && (from <= prev.to || (prev.kind === kind && kind !== 'block' && !source.slice(prev.to, from).split('\n').slice(1, -1).some(l => /\S/.test(l) && !/^\s*(\/\/|%)/.test(l))))) { prev.to = Math.max(prev.to, to); return; }
      sections.push({ kind, name, from, to });
    };
    for (const s of stmts) {
      const ts = s.toks, h = ts[0], endT = s.end || ts[ts.length - 1];
      if (s.empty || !h) continue;
      if (s.intrudes && curSec) { sections.push(curSec); curSec = null; }
      if (s.opens) { const a = mapBack(macro, h.from, h.to); if (a) curSec = { kind: 'block', name: s.opens, from: lineOfPos(a.from).from, to: lineOfPos(a.from).to }; continue; }
      if (curSec && s.block) { const b = mapBack(macro, endT.from, endT.to); if (b) curSec.to = Math.max(curSec.to, lineOfPos(Math.max(b.from, b.to - 1)).to); if (s.closes) { sections.push(curSec); curSec = null; } continue; }
      if (s.block) continue;
      const kind = h.t === 'id' && DECLS[h.v] ? 'decl' : h.t === 'id' && isOp(ts[1], '=') ? 'calib' : 'cmd';
      push(kind, null, h, endT);
    }
    if (curSec) { curSec.to = source.length; sections.push(curSec); }
  }
  sections.sort((a, b) => a.from - b.from);
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i], prevTo = i ? sections[i - 1].to : -1;
    // comment lines just above
    let from = sec.from, title = null;
    while (from > 0) {
      const ln = lineOfPos(from - 1);
      if (ln.from <= prevTo || !/^\s*(\/\/|%)/.test(ln.text) || (header && ln.from <= header.to)) break;
      if (!title) { const t = ln.text.replace(/^\s*(\/\/+|%+)/, '').replace(/^[\s\-=*#~_]+|[\s\-=*#~_]+$/g, ''); if (t) { title = t; const at = ln.from + ln.text.indexOf(t); sec.titleRange = { from: at, to: at + t.length, was: t }; } }
      from = ln.from;
    }
    sec.from = from; sec.title = title;
    sec.label = sec.kind === 'block' ? sec.name : sec.kind === 'decl' ? 'Declarations' : sec.kind === 'calib' ? 'Parameter values' : 'Commands';
    const inside = (p) => p >= sec.from && p <= sec.to;
    const ds = out.filter(d => inside(d.from) && d.rule !== 'desc.number');
    sec.errors = ds.filter(d => d.severity === 'error').length; sec.warnings = ds.filter(d => d.severity === 'warning').length;
    const plu = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const declaredIn = (type) => [...symbols.values()].filter(v => v.type === type && v.decl && inside(v.decl.from)).length;
    let summary = '', ok = null;
    if (sec.kind === 'decl') summary = [declaredIn('endo') && plu(declaredIn('endo'), 'variable'), declaredIn('exo') && plu(declaredIn('exo'), 'shock'), declaredIn('param') && plu(declaredIn('param'), 'parameter')].filter(Boolean).join(' · ');
    else if (sec.kind === 'calib') { const missing = params.filter(p => !assignedParams.has(p) && (inModel.has(p) || usedAnywhere.has(p))).length; summary = missing ? `${plu(missing, 'parameter')} without a value` : `every parameter has a value`; ok = !missing; }
    else if (sec.kind === 'cmd') { const names = []; for (const s of stmts) { const h = s.toks[0]; if (!s.block && h && COMMANDS[h.v] && !isOp(s.toks[1], '=')) { const a = mapBack(macro, h.from, h.to); if (a && inside(a.from) && !names.includes(h.v)) names.push(h.v); } } summary = names.slice(0, 5).join(' · ') + (names.length > 5 ? ' …' : ''); }
    else if (sec.name === 'model') { const n = eqInfo.filter(e => inside(e.from)).reduce((a, e) => a + (e.last - e.n + 1), 0); summary = `${plu(n, 'equation')} · ${plu(endo.length, 'variable')} in var`; ok = sections.filter(x => x.name === 'model').length > 1 ? null : nEq === endo.length; }
    else if (sec.name === 'steady_state_model') { summary = `sets ${ssm.assigned.size} of ${plu(endo.length, 'variable')}`; ok = ssm.assigned.size === endo.length; }
    else if (sec.name === 'shocks') { const used = exo.filter(x => inModel.has(x)); const set = used.filter(x => shockVar.has(x)); summary = used.length ? `${set.length} of ${plu(used.length, 'shock')} with a variance` : ''; ok = used.length ? set.length === used.length || detShocks : null; }
    else if (sec.name === 'initval' || sec.name === 'endval') summary = `${plu(initval.assigned.size, 'value')}`;
    else if (/^estimated_params/.test(sec.name)) { let n = 0; for (const s of stmts) if (s.block === sec.name && s.toks.length && !s.closes) n++; summary = `${plu(n, 'row')}`; }
    sec.summary = summary; sec.ok = ok;
  }

  // ---- rows: the column view ---------------------------------------------------------------------------------
  // For each line the notepad can show as a neat row: what it holds. A line it cannot read safely (macros, two kinds
  // of statement on one line, anything unusual) is left out, and the notepad shows it as it is.
  const rows = [];
  {
    const st = [];       // statements in file positions
    for (const s of stmts) {
      if (s.empty || !s.toks.length) continue;
      const a = mapBack(macro, s.toks[0].from, s.toks[0].to), endT = s.end || s.toks[s.toks.length - 1], b = mapBack(macro, endT.from, endT.to);
      if (!a || !b) continue;
      st.push({ s, from: a.from, to: b.to, first: lineOfPos(a.from).from, last: lineOfPos(Math.max(a.from, b.to - 1)).from });
    }
    const byLine = new Map();
    for (const x of st) for (let p = x.first; p <= x.last;) { const ln = lineOfPos(p); (byLine.get(ln.from) || byLine.set(ln.from, []).get(ln.from)).push(x); if (ln.to >= source.length) break; p = ln.to + 1; if (p > x.last) break; }
    const eqByFrom = new Map(eqInfo.map(e => [e.from, e]));
    const val = (from, to) => source.slice(from, to).trim();
    const declTable = { var: 'endo', varexo: 'exo', varexo_det: 'exo_det', parameters: 'param', trend_var: 'trend', log_trend_var: 'trend', model_local_variable: 'local' };
    const inSec = (pos) => sections.find(x => pos >= x.from && pos <= x.to);
    let pos = 0;
    while (pos <= source.length) {
      const ln = lineOfPos(pos), next = ln.to + 1;
      const here = byLine.get(ln.from) || [];
      const com = commentIn(ln), code = com ? source.slice(ln.from, com.from) : ln.text;
      const base = { from: ln.from, to: ln.to, comment: com ? { from: com.from, to: com.to, desc: com.desc, descFrom: com.descFrom, descTo: com.descTo, num: com.num, numFrom: com.numFrom } : null };
      const push = (r) => rows.push({ ...base, ...r, stmtFrom: Math.min(...here.map(x => x.from), ln.from), stmtTo: Math.max(...here.map(x => x.to), ln.to) });
      const whole = here.every(x => x.from >= ln.from && x.to <= ln.to);
      const sec = inSec(ln.from);
      if (/@/.test(ln.text) || (header && ln.from >= header.from && ln.from <= header.to)) { pos = next; continue; }
      if (!here.length) {
        if (com && !/\S/.test(code) && sec && sec.title && rows.every(x => x.from < sec.from || x.from > sec.to) && !(sec.kind === 'block' && ln.from > sec.from && false)) {
          // comment lines at the top of a card: the last one is the card's title
          let k = ln.to + 1, onlyComments = true; while (k < source.length) { const l2 = lineOfPos(k); if (byLine.has(l2.from)) break; if (!/^\s*(\/\/|%)/.test(l2.text)) { onlyComments = false; break; } k = l2.to + 1; }
          if (onlyComments) { push({ type: 'faint', title: true }); pos = next; continue; }
        }
        if (com && !/\S/.test(code) && sec && sec.kind === 'block' && sec.name === 'model' && ln.from > sec.from) {
          const nextEq = rows.length; void nextEq;
          push({ type: 'note', text: com.desc || '' });
        }
        else if (/^\s*;\s*$/.test(code) && sec?.kind === 'decl') push({ type: 'faint' });
        pos = next; continue;
      }
      const one = here.length === 1 ? here[0] : null, s1 = one?.s, h = s1?.toks[0];
      // a declaration (one statement, possibly over several lines)
      if (one && !s1.block && h.t === 'id' && declTable[h.v] !== undefined && !isOp(s1.toks[1], '(')) {
        const items = [];
        for (const [n, v] of symbols) if (v.decl && v.decl.from >= ln.from && v.decl.to <= ln.to && v.type !== 'local' || (v.type === 'local' && v.decl && v.decl.from >= ln.from && v.decl.to <= ln.to && h.v === 'model_local_variable')) items.push({ name: n, at: v.decl.from });
        const kwHere = one.from >= ln.from;
        push({ type: 'decl', kw: kwHere ? h.v : null, kind: declTable[h.v], items: items.sort((a, b) => a.at - b.at).map(x => x.name) });
        pos = next; continue;
      }
      // parameter values: NAME = value; (one or more, each whole on the line)
      if (whole && here.every(x => !x.s.block && x.s.toks[0].t === 'id' && isOp(x.s.toks[1], '=') && !COMMANDS[x.s.toks[0].v] && !DECLS[x.s.toks[0].v])) {
        const items = here.map(x => { const t = x.s.toks; const eq = mapBack(macro, t[1].from, t[1].to); return { name: t[0].v, value: val(eq.to, x.s.end ? mapBack(macro, x.s.end.from, x.s.end.to).from : x.to), valueFrom: eq.to }; });
        push({ type: 'calib', items }); pos = next; continue;
      }
      if (one && s1.opens && whole) { push({ type: 'head', block: s1.opens }); pos = next; continue; }
      if (one && s1.closes && whole) { push({ type: 'faint' }); pos = next; continue; }
      const blk = here[0].s.block, kind = blk && BLOCKS[blk]?.kind;
      if (one && kind === 'model') {
        const ts = s1.toks; let k = 0;
        if (isOp(ts[0], '[')) k = matchClose(ts, 0) + 1;
        const firstLine = one.first === ln.from;
        const codeStartTok = ts[k];
        const csPos = codeStartTok ? mapBack(macro, codeStartTok.from, codeStartTok.to)?.from : null;
        if (csPos == null) { pos = next; continue; }
        const lineCodeFrom = Math.max(ln.from, firstLine ? csPos : ln.from), lineCodeTo = ln.from + code.replace(/\s+$/, '').length;
        if (lineCodeFrom >= lineCodeTo) { push({ type: 'faint' }); pos = next; continue; }
        if (isOp(ts[k], '#')) { push({ type: 'eq', local: ts[k + 1]?.v || '', first: firstLine, codeFrom: lineCodeFrom, codeTo: lineCodeTo }); pos = next; continue; }
        const e = eqByFrom.get(one.from);
        // a comment line just above that names this equation: its name shows in the row, so the line itself stays quiet
        if (firstLine && e?.descFrom === 'above') { const prev = rows[rows.length - 1]; if (prev && prev.type === 'note' && prev.to + 1 === ln.from) { prev.type = 'faint'; prev.named = true; } }
        push({ type: 'eq', n: e?.n ?? null, last: e?.last ?? null, name: e?.desc || null, eqFrom: e?.from ?? null, first: firstLine, codeFrom: lineCodeFrom, codeTo: lineCodeTo });
        pos = next; continue;
      }
      if (whole && kind === 'shocks' && here.every(x => x.s.block === blk)) {
        // var X; stderr e;   var X = e;   var X, Y = e;   corr X, Y = e;
        const items = []; let ok = true;
        for (const x of here) {
          const t = x.s.toks, hv = t[0].v;
          const endPos = x.s.end ? mapBack(macro, x.s.end.from, x.s.end.to).from : x.to;
          if (hv === 'var' || hv === 'corr') {
            const names = []; let j = 1; while (j < t.length && !isOp(t[j], '=')) { if (t[j].t === 'id') names.push(t[j].v); j++; }
            const v = j < t.length ? val(mapBack(macro, t[j].from, t[j].to).to, endPos) : null;
            items.push({ names, corr: hv === 'corr' || names.length > 1, variance: v });
          } else if (hv === 'stderr' && items.length) items[items.length - 1].std = val(mapBack(macro, t[0].from, t[0].to).to, endPos);
          else ok = false;
        }
        if (ok && items.length) push({ type: 'shock', items }); pos = next; continue;
      }
      if (whole && kind === 'assign' && here.every(x => x.s.block === blk)) {
        const items = []; let ok = true;
        for (const x of here) {
          const t = x.s.toks; let j = 1;
          if (t[0].t !== 'id') { ok = false; break; }
          let lag = '';
          if (isOp(t[1], '(')) { j = matchClose(t, 1) + 1; lag = t.slice(1, j).map(q => q.v).join(''); }
          if (!isOp(t[j], '=')) { ok = false; break; }
          const endPos = x.s.end ? mapBack(macro, x.s.end.from, x.s.end.to).from : x.to;
          items.push({ name: t[0].v + lag, sym: t[0].v, value: val(mapBack(macro, t[j].from, t[j].to).to, endPos) });
        }
        if (ok && items.length) push({ type: 'assign', block: blk, items }); pos = next; continue;
      }
      if (one && whole && kind === 'estim') {
        const t = s1.toks, endPos = s1.end ? mapBack(macro, s1.end.from, s1.end.to).from : one.to;
        // split the row at top-level commas
        const parts = []; let d = 0, startTok = 0;
        for (let j = 0; j <= t.length; j++) { const q = t[j]; if (q && (isOp(q, '(') || isOp(q, '['))) d++; else if (q && (isOp(q, ')') || isOp(q, ']'))) d--; if (!q || (!d && isOp(q, ','))) { const a = t[startTok], b = t[j - 1]; if (a && b) { const A = mapBack(macro, a.from, a.to), B = mapBack(macro, b.from, b.to); parts.push(source.slice(A.from, B.to).trim()); } startTok = j + 1; } }
        const pi = parts.findIndex(x => PRIORS.includes(x));
        const row = { type: 'estim', block: blk, name: parts[0] || '' };
        if (pi >= 0) { row.prior = parts[pi].replace(/_pdf$/, ''); row.mean = parts[pi + 1] || ''; row.std = parts[pi + 2] || ''; row.start = pi >= 2 ? parts[1] : ''; row.bounds = pi >= 4 ? `${parts[2]} … ${parts[3]}` : ''; row.more = parts.slice(pi + 3).join(', '); }
        else { row.start = parts[1] || ''; row.bounds = parts.length >= 4 ? `${parts[2]} … ${parts[3]}` : ''; }
        void endPos; push(row); pos = next; continue;
      }
      pos = next;
      if (ln.to >= source.length) break;
    }
  }

  // the commands the file runs, in order, with their options (for the title card's run line)
  const cmdList = [];
  for (const s of stmts) {
    const h = s.toks[0]; if (s.block || !h || h.t !== 'id' || !COMMANDS[h.v] || isOp(s.toks[1], '=') || COMMANDS[h.v].expr) continue;
    if (/^(varobs|external_function|model_options|prior|set_dynare_seed|set_time|options_)$/.test(h.v)) continue;
    let opts = '';
    if (isOp(s.toks[1], '(')) { const e = matchClose(s.toks, 1); const a = mapBack(macro, s.toks[1].from, s.toks[1].to), b = e > 0 ? mapBack(macro, s.toks[e].from, s.toks[e].to) : null; if (a && b) opts = source.slice(a.from, b.to).replace(/\s+/g, ''); }
    cmdList.push({ name: h.v, text: h.v + (opts.length > 28 ? opts.slice(0, 26) + '…)' : opts) });
  }
  const lags = [];
  for (const u of uses) if (u.lagFrom != null && !u.macro) { const m = mapBack(macro, u.lagFrom, u.lagTo); if (m) lags.push({ ...m, lag: u.lag }); }
  const mapList = (l) => l.map(x => ({ ...x, ...(mapBack(macro, x.from, x.to ?? x.from + 1) || { from: -1, to: -1 }) })).filter(x => x.from >= 0)
    .map(x => { if (!x.eq || x.label) return x; const e = source.indexOf('\n', x.from); const line = source.slice(x.from, e < 0 ? source.length : e).trim(); return { ...x, label: line.length > 48 ? line.slice(0, 46) + '…' : line }; });
  const outl = mapList(outline).map(o => { if (!o.eq) return o; const e = eqInfo.find(x => x.from === o.from); return e ? { ...o, label: `${e.n}${e.last > e.n ? '–' + e.last : ''}. ${e.desc || o.label}` } : o; });
  return {
    diagnostics: out, symbols, lags, blocks: mapList(blocks), outline: header ? [{ kind: 'title', label: header.title || 'Title', from: header.from }, ...outl] : outl, header, macro, labels, equations: eqInfo, sections, rows,
    stats: { equations: nEq, endogenous: endo.length, shocks: exo.length, parameters: params.length,
      missingValues: params.filter(p => !assignedParams.has(p) && (inModel.has(p) || usedAnywhere.has(p))).length,
      estimated: stmts.filter(s => s.block === 'estimated_params' && s.toks.length && !s.closes && !s.opens).length },
    commands: cmdList,
  };
}

// ---- the title section ----------------------------------------------------------------------------------------
// A comment block at the top of the file between two ruled lines (// ===== or // -----, five or more): its first line
// is the title, lines such as "Author: …" or "University: …" are fields, and the other lines describe the model.
// a ruled line: // ====, // ----, %%%%%%%%, //////// … (at least five rule characters)
const RULE = /^\s*(?:\/\/|%)[\s=\-*#~_/%]*$/;
const isRule = (t) => RULE.test(t) && (t.replace(/\s/g, '').match(/[=\-*#~_/%]/g) || []).length >= 7;
const FIELD_KEYS = /^(authors?|names?|by|university|universities|institution|affiliation|department|faculty|school|supervisors?|co-?supervisors?|second supervisor|supervised by|advisors?|co-?advisors?|e-?mail|contact|date|created|updated|last updated|version|dynare|matlab|octave|notes?|references?|paper|source|licen[cs]e|project|title|model|description|status|data|calibration|estimation)$/i;
export function parseHeader(source) {
  const lines = []; let p = 0;
  while (p <= source.length) { const e = source.indexOf('\n', p); const end = e < 0 ? source.length : e; lines.push({ from: p, to: end, text: source.slice(p, end) }); if (e < 0) break; p = e + 1; }
  let i = 0; while (i < lines.length && !lines[i].text.trim()) i++;
  if (i >= lines.length || !isRule(lines[i].text)) return null;
  const start = i, body = [];
  let end = -1;
  for (let j = i + 1; j < lines.length && j < i + 60; j++) {
    const t = lines[j].text;
    if (isRule(t)) { end = j; break; }
    if (!t.trim()) continue;                                // blank lines inside are fine
    if (!/^\s*(\/\/|%)/.test(t)) return null;            // otherwise the block must be comments only
    // a closing rule written at the end of the last line: "// notes ====="
    const tail = /^(.*?)\s*[=]{5,}\s*$/.exec(t);
    if (tail && /\S/.test(tail[1].replace(/^\s*(\/\/+|%+)/, ''))) { body.push({ ...lines[j], text: tail[1], ruleAfter: true }); end = j; break; }
    body.push(lines[j]);
  }
  if (end < 0) return null;
  const h = { from: lines[start].from, to: lines[end].to, title: null, desc: [], fields: [] };
  for (const l of body) {
    const raw = l.text.replace(/^\s*(\/\/+|%+)\s?/, ''), t = raw.trim();
    if (!t) continue;
    const textFrom = l.from + l.text.indexOf(t);
    const f = /^([A-Za-z][\w .\-]{0,24}?)\s*:\s*(.*)$/.exec(t);
    if (f && FIELD_KEYS.test(f[1].trim())) {
      const k = f[1].trim();
      if (/^title$/i.test(k) && !h.title) { h.title = f[2].trim(); h.titleFrom = textFrom + t.indexOf(f[2]); continue; }
      const v = f[2].trim();
      h.fields.push({ key: k[0].toUpperCase() + k.slice(1), value: v, from: v ? textFrom + t.lastIndexOf(v) : (l.ruleAfter ? textFrom + t.length : l.to), line: l.from });
      continue;
    }
    if (!h.title) { h.title = t; h.titleFrom = textFrom; continue; }
    // written without a colon: "Supervised by Prof. X", "Supervisor Prof. X", "Supervisors - A and B"
    const sv = /^(supervised by|co-?supervised by|co-?supervisors?|supervisors?|advisors?|advised by)\b\s*[-–—]?\s*(.+)$/i.exec(t);
    if (sv && sv[2].trim()) { const v = sv[2].trim(); h.fields.push({ key: 'Supervisor', value: v, from: textFrom + t.lastIndexOf(v), line: l.from }); continue; }
    // a line that names a university, college or institute (and has no colon) is the university
    if (!t.includes(':') && t.length < 90 && /\b(universit(y|ies|é|à|ät|ad)|college|institute|école|school of|faculty of|department of)\b/i.test(t) && !h.fields.some(f => /^(university|institution|affiliation)$/i.test(f.key))) { h.fields.push({ key: 'University', value: t, from: textFrom, line: l.from }); continue; }
    h.desc.push({ text: t, from: textFrom });
  }
  return h;
}
const ordinal = (d) => { const s = ['th', 'st', 'nd', 'rd'], v = d % 100; return d + (s[(v - 20) % 10] || s[v] || s[0]); };
export function headerTemplate(date = new Date()) {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const rule = '// ' + '='.repeat(73);
  return [rule, '// Title of the model', '// What the model is about, in a line or two', '// Author: ', '// University: ', '// Supervisor: ', '// Supervisor: ', `// Date: ${ordinal(date.getDate())} ${months[date.getMonth()]} ${date.getFullYear()}`, '// Dynare: 7.2', rule, '', ''].join('\n');
}

// Dynare's own labels: "C // consumption 1" -> "C (long_name='consumption')". Returns the changes.
export function commentsToLongNames(source, result) {
  const changes = [];
  for (const [n, v] of result.symbols) {
    if (!v.comment || !v.comment.desc || v.longName || !v.decl) continue;
    const esc = v.comment.desc.replace(/'/g, "''");
    changes.push({ from: v.decl.to, to: v.decl.to, insert: ` (long_name='${esc}')` });
    // the comment keeps only the number, if it had one
    const keep = v.comment.num != null ? `// ${v.comment.num}` : '';
    let from = v.comment.from; while (from > 0 && /[ \t]/.test(source[from - 1])) from--;
    changes.push({ from: keep ? v.comment.from : from, to: v.comment.to, insert: keep });
  }
  return changes;
}

export function contextAt(text, pos) {
  const toks = tokenize(text.slice(0, pos));
  const { stmts } = splitStatements(toks);
  const last = stmts[stmts.length - 1];
  const open = last && !last.end && last.missing == null && !last.empty ? last : null;   // the statement being typed
  let block = null;
  for (const s of stmts) { if (s === open) break; if (s.opens) block = s.opens; else if (s.closes || s.intrudes) block = null; }
  if (open) block = open.block;
  return { block, stmt: open ? open.toks : [], atStart: !open || (open.toks.length <= 1 && toks.length && toks[toks.length - 1].to >= pos) };
}
