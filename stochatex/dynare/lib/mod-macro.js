// Dynare's macro language, expanded the way Dynare does before it reads the model: @#define, @#include,
// @#for … @#endfor, @#if / @#ifdef / @#ifndef / @#elseif / @#else / @#endif and @{…}.
// The checks run on the expanded text; `map` gives, for every character of it, the place in the file it came
// from, so problems are underlined where they were written. Text from an @#include'd file is marked in `inc`.
// When something cannot be worked out (an @#if on an unknown value, a loop over an unknown list) the first
// branch or one pass is used and `uncertain` is set, so counts that depend on it are not reported.

const UNK = Symbol('unknown');
export const MACRO_PLACEHOLDER = 'MACRO__';

// ---- macro expressions ------------------------------------------------------------------------------
function lex(s) {
  const out = [], re = /\s*(?:(\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+)|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([A-Za-z_]\w*)|(\|\||&&|==|!=|<=|>=|[-+*/^()[\],:<>!=]))/y;
  let m; re.lastIndex = 0;
  while (re.lastIndex < s.length) {
    const at = re.lastIndex; m = re.exec(s);
    if (!m) { if (/^\s*$/.test(s.slice(at))) break; out.push({ t: 'bad', v: s[at] }); break; }
    if (m[1] != null) out.push({ t: 'num', v: +m[1] });
    else if (m[2] != null || m[3] != null) out.push({ t: 'str', v: (m[2] ?? m[3]).replace(/\\(.)/g, '$1') });
    else if (m[4] != null) out.push({ t: 'id', v: m[4] });
    else out.push({ t: 'op', v: m[5] });
  }
  return out;
}
const isUnk = (v) => v === UNK || (Array.isArray(v) && v.some(isUnk));
const FN = {
  length: (a) => (Array.isArray(a) || typeof a === 'string' ? a.length : UNK), isempty: (a) => (Array.isArray(a) || typeof a === 'string' ? a.length === 0 : UNK),
  floor: Math.floor, ceil: Math.ceil, round: Math.round, abs: Math.abs, sqrt: Math.sqrt, exp: Math.exp, log: Math.log, mod: (a, b) => a % b,
  max: (...a) => Math.max(...a), min: (...a) => Math.min(...a), sum: (a) => (Array.isArray(a) ? a.reduce((x, y) => x + y, 0) : UNK),
};
function evaluate(src, env) {
  const toks = typeof src === 'string' ? lex(src) : src;
  let i = 0;
  const peek = () => toks[i], isOp = (v) => toks[i] && toks[i].t === 'op' && toks[i].v === v, eat = (v) => (isOp(v) ? (i++, true) : false);
  const num = (f) => (a, b) => (typeof a === 'number' && typeof b === 'number' ? f(a, b) : UNK);
  const or = () => { let l = and(); while (eat('||')) { const r = and(); l = isUnk(l) || isUnk(r) ? UNK : !!(l || r); } return l; };
  const and = () => { let l = eq(); while (eat('&&')) { const r = eq(); l = isUnk(l) || isUnk(r) ? UNK : !!(l && r); } return l; };
  const same = (a, b) => (Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, k) => same(x, b[k])) : a === b);
  const eq = () => { let l = cmp(); for (;;) { if (eat('==')) { const r = cmp(); l = isUnk(l) || isUnk(r) ? UNK : same(l, r); } else if (eat('!=')) { const r = cmp(); l = isUnk(l) || isUnk(r) ? UNK : !same(l, r); } else return l; } };
  const cmp = () => {
    let l = inn();
    for (;;) {
      const op = ['<=', '>=', '<', '>'].find(o => isOp(o)); if (!op) return l; i++;
      const r = inn(); l = typeof l === 'number' && typeof r === 'number' ? (op === '<' ? l < r : op === '>' ? l > r : op === '<=' ? l <= r : l >= r) : UNK;
    }
  };
  const inn = () => { const l = range(); if (peek()?.t === 'id' && peek().v === 'in') { i++; const r = range(); return Array.isArray(r) && !isUnk(l) ? r.some(x => same(x, l)) : UNK; } return l; };
  const range = () => {
    const a = add(); if (!eat(':')) return a;
    let b = add(), step = 1; if (eat(':')) { step = b; b = add(); }
    if (typeof a !== 'number' || typeof b !== 'number' || typeof step !== 'number' || !step) return UNK;
    const out = []; for (let x = a; step > 0 ? x <= b + 1e-9 : x >= b - 1e-9; x += step) { out.push(x); if (out.length > 10000) break; }
    return out;
  };
  const add = () => {
    let l = mul();
    for (;;) {
      if (eat('+')) { const r = mul(); l = isUnk(l) || isUnk(r) ? UNK : Array.isArray(l) && Array.isArray(r) ? [...l, ...r] : typeof l === 'string' && typeof r === 'string' ? l + r : num((a, b) => a + b)(l, r); }
      else if (eat('-')) { const r = mul(); l = Array.isArray(l) && Array.isArray(r) && !isUnk(l) && !isUnk(r) ? l.filter(x => !r.some(y => same(x, y))) : num((a, b) => a - b)(l, r); }
      else return l;
    }
  };
  const mul = () => { let l = unary(); for (;;) { if (eat('*')) l = num((a, b) => a * b)(l, unary()); else if (eat('/')) l = num((a, b) => a / b)(l, unary()); else return l; } };
  const unary = () => { if (eat('!')) { const v = unary(); return isUnk(v) ? UNK : !v; } if (eat('-')) { const v = unary(); return typeof v === 'number' ? -v : UNK; } if (eat('+')) return unary(); return pow(); };
  const pow = () => { const b = post(); if (eat('^')) { const e = unary(); return num((x, y) => x ** y)(b, e); } return b; };
  const post = () => {
    let v = prim();
    while (isOp('[')) { i++; const k = or(); eat(']'); v = Array.isArray(v) && typeof k === 'number' ? (v[k - 1] ?? UNK) : Array.isArray(v) && Array.isArray(k) ? k.map(j => v[j - 1] ?? UNK) : UNK; }
    return v;
  };
  const prim = () => {
    const t = toks[i++];
    if (!t) return UNK;
    if (t.t === 'num' || t.t === 'str') return t.v;
    if (t.t === 'op' && t.v === '(') { const first = or(); if (eat(',')) { const tup = [first]; do tup.push(or()); while (eat(',')); eat(')'); return tup; } eat(')'); return first; }
    if (t.t === 'op' && t.v === '[') { const arr = []; if (!eat(']')) { do arr.push(or()); while (eat(',')); if (!eat(']')) { while (i < toks.length && !eat(']')) i++; return UNK; } } return arr; }
    if (t.t === 'id') {
      if (t.v === 'true') return true; if (t.v === 'false') return false;
      if (isOp('(')) {
        i++; const args = []; if (!eat(')')) { do args.push(or()); while (eat(',')); eat(')'); }
        if (t.v === 'defined') return true;   // handled before evaluation (needs the name, not its value)
        const user = env.get(t.v);
        if (user && user.fn) { const sub = new Map(env); user.params.forEach((p, k) => sub.set(p, args[k])); return evaluate(user.body, sub); }
        if (FN[t.v]) return args.some(isUnk) ? UNK : FN[t.v](...args);
        return UNK;
      }
      return env.has(t.v) ? env.get(t.v) : UNK;
    }
    return UNK;
  };
  try { const v = or(); return i < toks.length ? UNK : v; } catch { return UNK; }
}
const show = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(+v.toPrecision(15))) : typeof v === 'string' ? v : typeof v === 'boolean' ? (v ? 'true' : 'false') : Array.isArray(v) ? '[' + v.map(x => (typeof x === 'string' ? `"${x}"` : show(x))).join(', ') + ']' : MACRO_PLACEHOLDER);

// ---- the file as a tree of lines and directives -------------------------------------------------------
const DIRECTIVE = /^([ \t]*)@#[ \t]*([A-Za-z_]+)\b(.*)$/;
function tree(src) {
  const lines = []; let s = 0;
  for (;;) { const e = src.indexOf('\n', s); lines.push({ start: s, end: e < 0 ? src.length : e, text: src.slice(s, e < 0 ? src.length : e), nl: e >= 0 }); if (e < 0) break; s = e + 1; }
  const root = [], stack = [{ kids: root }], errors = [];
  for (const ln of lines) {
    const m = DIRECTIVE.exec(ln.text);
    const top = stack[stack.length - 1];
    const into = top.branch ? top.branch.kids : top.kids;
    if (!m) { into.push({ k: 'text', ln }); continue; }
    const word = m[2], arg = m[3].trim(), at = { from: ln.start + m[1].length, to: ln.end };
    if (word === 'for') { const node = { k: 'for', arg, ln, at, kids: [] }; into.push(node); stack.push(node); }
    else if (word === 'if' || word === 'ifdef' || word === 'ifndef') { const node = { k: 'if', ln, at, branches: [] }; node.branch = { kind: word, arg, kids: [] }; node.branches.push(node.branch); into.push(node); stack.push(node); }
    else if (word === 'elseif' || word === 'else') {
      if (top.k !== 'if') { errors.push({ ...at, rule: 'macro.stray', title: `@#${word} without @#if`, message: `There is no open @#if for this @#${word}.` }); into.push({ k: 'dir', ln }); continue; }
      top.branch = { kind: word, arg, kids: [] }; top.branches.push(top.branch); top.kids2 = true; top.extra = (top.extra || []).concat(ln);
    }
    else if (word === 'endfor' || word === 'endif') {
      const want = word === 'endfor' ? 'for' : 'if';
      if (top.k !== want) { errors.push({ ...at, rule: 'macro.stray', title: `@#${word} without @#${want}`, message: top.k ? `This @#${word} closes nothing: the open block is @#${top.k} (line ${lineOf(src, top.at.from)}).` : `There is no open @#${want} for this @#${word}.` }); into.push({ k: 'dir', ln }); continue; }
      top.endLn = ln; delete top.branch; stack.pop();
    }
    else into.push({ k: 'dir', word, arg, ln, at });
  }
  for (const open of stack.slice(1)) errors.push({ ...open.at, rule: 'macro.unclosed', title: `@#${open.k} has no @#end${open.k}`, message: `This @#${open.k} is never closed, so Dynare stops. Add @#end${open.k} where it should end.` });
  for (const open of stack.slice(1)) delete open.branch;
  return { root, errors };
}
const lineOf = (src, pos) => src.slice(0, pos).split('\n').length;

// ---- expand --------------------------------------------------------------------------------------------
// readFile(name) -> text | null (not found) | undefined (cannot look: no folder)
export function expandMacros(src, { readFile, env = new Map(), depth = 0 } = {}) {
  const out = [], map = [], inc = [];
  const res = { uncertain: false, errors: [], includes: [], defines: new Set(), hasMacros: /@#|@\{/.test(src), unresolved: false };
  const push = (s, at, fixed, from = 0) => { for (let k = 0; k < s.length; k++) { out.push(s[k]); map.push(fixed ? at : at + k); inc.push(from); } };
  const t = tree(src); res.errors.push(...t.errors);
  const subst = (ln, envNow, from, base) => {
    const s = ln.text; let k = 0;
    for (;;) {
      const j = s.indexOf('@{', k);
      if (j < 0) { push(s.slice(k), base + k, false, from); break; }
      push(s.slice(k, j), base + k, false, from);
      let d = 1, e = j + 2; while (e < s.length && d) { if (s[e] === '{') d++; else if (s[e] === '}') d--; e++; }
      const v = evaluate(s.slice(j + 2, e - 1), envNow);
      if (isUnk(v)) res.uncertain = true;
      push(isUnk(v) ? MACRO_PLACEHOLDER : show(v), base + j, true, from);
      k = e;
    }
  };
  const nl = (ln, from, base) => { if (ln.nl) push('\n', base + (ln.end - ln.start), true, from); };
  const run = (nodes, envNow, from) => {
    for (const n of nodes) {
      const base = n.ln.start;
      if (n.k === 'text') { subst(n.ln, envNow, from, base); nl(n.ln, from, base); continue; }
      if (n.k === 'dir') {
        nl(n.ln, from, base);
        if (n.word === 'define') {
          const m = /^([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?\s*(?:=\s*([\s\S]*))?$/.exec(n.arg);
          if (!m) continue;
          res.defines.add(m[1]);
          if (m[2] != null) envNow.set(m[1], { fn: true, params: m[2].split(',').map(x => x.trim()).filter(Boolean), body: m[3] || '' });
          else { const v = m[3] == null ? 1 : evaluate(m[3], envNow); envNow.set(m[1], v); if (isUnk(v)) res.uncertain = true; }
        } else if (n.word === 'include') {
          let name = n.arg; const q = /^["'](.*)["']$/.exec(name);
          if (q) name = q[1]; else { const v = evaluate(name, envNow); name = typeof v === 'string' ? v : null; }
          const entry = { name, from: n.at.from, to: n.at.to, found: false };
          res.includes.push(entry);
          if (!name) { res.uncertain = true; continue; }
          const text = depth < 8 && readFile ? readFile(name) : undefined;
          if (text == null) {
            res.unresolved = true; res.uncertain = true;
            if (text === null) res.errors.push({ ...n.at, rule: 'macro.include', title: `${name} is not in the folder`, message: `@#include "${name}" names a file that is not in this folder, so Dynare would stop. Check the name and the capitals.` });
            continue;
          }
          entry.found = true;
          const sub = expandMacros(text, { readFile, env: envNow, depth: depth + 1 });
          if (sub.uncertain) res.uncertain = true; if (sub.unresolved) res.unresolved = true;
          for (const d of sub.defines) res.defines.add(d);
          push(sub.text, n.at.from, true, 1);
          if (!sub.text.endsWith('\n')) push('\n', n.at.from, true, 1);
        } else if (n.word === 'error') res.errors.push({ ...n.at, rule: 'macro.error', severity: 'info', title: 'An @#error line', message: 'Dynare stops with this message when it reaches this line.' });
        continue;
      }
      if (n.k === 'for') {
        nl(n.ln, from, base);
        const m = /^(?:\(\s*([^)]*)\)|([A-Za-z_]\w*))\s+in\s+([\s\S]*?)(?:\s+when\s+([\s\S]*))?$/.exec(n.arg);
        let list = m ? evaluate(m[3], envNow) : UNK;
        const names = m ? (m[1] ? m[1].split(',').map(x => x.trim()) : [m[2]]) : [];
        if (!Array.isArray(list) || isUnk(list) && !list.length) { res.uncertain = true; list = [UNK]; }
        for (const item of list.slice(0, 2000)) {
          const sub = new Map(envNow);
          if (names.length > 1) names.forEach((nm, k) => sub.set(nm, Array.isArray(item) ? item[k] ?? UNK : UNK)); else if (names[0]) sub.set(names[0], item);
          if (item === UNK) res.uncertain = true;
          if (m && m[4]) { const c = evaluate(m[4], sub); if (isUnk(c)) res.uncertain = true; else if (!c) continue; }
          run(n.kids, sub, from);
          for (const [k, v] of sub) if (!names.includes(k)) envNow.set(k, v);   // @#define inside a loop stays defined
        }
        if (n.endLn) nl(n.endLn, from, n.endLn.start);
        continue;
      }
      if (n.k === 'if') {
        nl(n.ln, from, base);
        let chosen = null;
        for (const b of n.branches) {
          if (b.kind === 'else') { chosen = b; break; }
          const v = b.kind === 'ifdef' ? envNow.has(b.arg.trim()) : b.kind === 'ifndef' ? !envNow.has(b.arg.trim())
            : evaluate(b.arg.replace(/\bdefined\s*\(\s*([A-Za-z_]\w*)\s*\)/g, (_, nm) => (envNow.has(nm) ? 'true' : 'false')), envNow);
          if (isUnk(v)) { res.uncertain = true; chosen = b; break; }
          if (v) { chosen = b; break; }
        }
        for (const b of n.branches) { if (b === chosen) run(b.kids, envNow, from); else blank(b.kids, from); }
        for (const ln of n.extra || []) nl(ln, from, ln.start);
        if (n.endLn) nl(n.endLn, from, n.endLn.start);
      }
    }
  };
  // a branch not taken: keep its line breaks only, so the lines after it stay in step
  const blank = (nodes, from) => { for (const n of nodes) { nl(n.ln, from, n.ln.start); if (n.kids) blank(n.kids, from); if (n.branches) for (const b of n.branches) blank(b.kids, from); for (const ln of n.extra || []) nl(ln, from, ln.start); if (n.endLn) nl(n.endLn, from, n.endLn.start); } };
  run(t.root, env, 0);
  map.push(src.length); inc.push(0);
  res.text = out.join(''); res.map = map; res.inc = inc; res.env = env;
  return res;
}
// a range of the expanded text -> the range of the file it came from; null when it came from an @#include
export function mapBack(x, from, to) {
  if (!x.map) return { from, to };
  if (x.inc[from]) return null;
  const a = x.map[from], b = to > from ? x.map[to - 1] + 1 : a;
  return { from: a, to: Math.max(a, b) };
}
export { evaluate as evaluateMacro, UNK };
