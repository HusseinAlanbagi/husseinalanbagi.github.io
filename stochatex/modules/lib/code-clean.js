// Cleaning the LaTeX code (round 13, item 6): one cleaner for the whole source, equations included.
// Every rule that is on by default changes only the layout of the code, never what the PDF shows (spaces, line
// breaks, indentation, braces TeX ignores). Rules that could change the output are suggestions, off by default.
// Never touched: verbatim-like environments, comment environments, \iffalse … \fi (so commented-out parts),
// the text of % comments, \verb, \url and \href addresses.
//   cleanCode(text, { rules, indent, autoSize, tidy })  -> { text, counts: { rule: n } }   (run until nothing changes)
//   lineDiff(a, b)                                      -> hunks [{ a0, a1, b0, b1 }] (line ranges, end exclusive)
//   applyHunks(a, b, hunks, keep)                       -> the text with only the kept hunks applied
//   report(files)                                       -> notes [{ file, line, message }] (unused macros and labels, missing labels)
import { scanIssues } from './clean.js';

export const GROUPS = ['Layout', 'Text', 'Equations', 'Preamble'];
// [id, group, name, what it does, on by default]
export const RULES = [
  ['trailing', 'Layout', 'Spaces at the end of lines', 'Removed; LaTeX ignores them.', true],
  ['tabs', 'Layout', 'Tabs', 'Tabs at the start of a line become spaces.', true],
  ['blank', 'Layout', 'Runs of blank lines', 'Several blank lines become one (one blank line is still a new paragraph).', true],
  ['final', 'Layout', 'End of the file', 'The file ends with one line break.', true],
  ['envLines', 'Layout', '\\begin and \\end on their own lines', 'For display maths and lists, so each environment starts and ends on its own line (a \\label right after \\begin stays there).', true],
  ['items', 'Layout', '\\item on its own line', 'Several \\item on one line are put on separate lines.', true],
  ['sections', 'Layout', 'A blank line before headings', '\\section, \\subsection … get one blank line above them.', true],
  ['indent', 'Layout', 'Indentation', 'The inside of every environment is indented by its depth (the preamble and the document itself are not).', true],
  ['spaces', 'Text', 'Double spaces', 'Several spaces inside a line become one (not in tables or aligned rows, where spaces line things up).', true],
  ['emptyText', 'Text', 'Empty formatting', '\\textbf{}, \\emph{} … with nothing inside are removed.', true],
  ['dots', 'Text', '... → \\dots', 'Three dots become \\dots (spacing changes slightly in the PDF).', false],
  ['quotes', 'Text', '"quotes" → ``quotes\'\'', 'Straight double quotes become proper opening and closing quotes (changes the PDF).', false],
  ['tilde', 'Text', 'A tie before \\ref, \\eqref, \\cite', '"see \\eqref{x}" becomes "see~\\eqref{x}", so the number never starts a line (changes line breaks).', false],
  ['eqBraces', 'Equations', 'Braces that do nothing', 'x_{t} → x_t, x^{2} → x^2, {{a}} → {a}, a+{b} → a+b, empty x^{} and \\mathrm{}, \\operatorname{sin} → \\sin.', true],
  ['eqSpacing', 'Equations', 'Spacing in display equations', 'One space around = and relations and around + − between terms; none inside scripts.', true],
  ['alignRows', 'Equations', 'One row per line', 'In align and the like, each row on its own line ending in \\\\, with \\label, \\nonumber and \\tag at the end of its row.', true],
  ['alignAmp', 'Equations', 'Line up the & markers', 'The & of the rows of an align are put in one column in the code.', true],
  ['eqLabel', 'Equations', '\\label after \\begin{equation}', 'An equation\'s \\label goes right after \\begin{equation}, as the visual editor writes it.', true],
  ['mathlive', 'Equations', 'Left-overs of the visual editor', '\\mleft / \\mright → \\left / \\right, empty \\placeholder{} removed.', true],
  ['leftRight', 'Equations', '\\left( … \\right) around simple content', 'Plain brackets when nothing tall is inside (they look tighter; changes the PDF slightly).', false],
  ['dollars', 'Equations', '$$ … $$ → \\[ … \\]', 'The LaTeX way to write display maths ($$ has wrong spacing; changes the PDF slightly).', false],
  ['eqnarray', 'Equations', 'eqnarray → align', 'align has the right spacing around = (changes the PDF).', false],
  ['oldFonts', 'Equations', 'Old commands in maths', '{a \\over b} → \\frac{a}{b}, \\mbox → \\text, {\\rm x} → \\mathrm{x}, {\\bf x} → \\mathbf{x}, {\\it x} → \\mathit{x}.', false],
  ['packages', 'Preamble', 'Packages loaded twice', 'Extra copies removed, options combined (as "Tidy packages"); hyperref and cleveref stay last.', true],
].map(([id, group, name, desc, on]) => ({ id, group, name, desc, on }));
export const DEFAULTS = Object.fromEntries(RULES.map(r => [r.id, r.on]));

const MATH_ENVS = 'equation|align|alignat|flalign|gather|multline|eqnarray|displaymath|math';
const ROWS_ENVS = /^(align|alignat|flalign|eqnarray|gather|aligned|alignedat|split|gathered)\*?$/;
const AMP_ENVS = /^(align|alignat|flalign|eqnarray|aligned|alignedat|split)\*?$/;
const LIST_ENVS = /^(itemize|enumerate|description|compactitem|compactenum|inparaenum|asparaenum)$/;
const OWNLINE_ENVS = new RegExp(`^(?:(?:${MATH_ENVS})\\*?|itemize|enumerate|description)$`);
const FROZEN_ENVS = /^(verbatim\*?|Verbatim\*?|BVerbatim|LVerbatim|lstlisting|minted|comment|alltt|filecontents\*?|tikzpicture|pgfpicture|forest|luacode\*?|pycode|sageblock|sagesilent|asy|dot2tex|lstinline)$/;
const HEAD = /^\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*[[{]/;

// ---------------------------------------------------------------- what may not be touched
const commentAt = (line) => { for (let i = 0; i < line.length; i++) { if (line[i] === '\\') { i++; continue; } if (line[i] === '%') return i; } return -1; };
// lines (0-based) that belong to a verbatim-like environment, a comment environment or \iffalse … \fi
function frozenLines(lines) {
  const out = new Array(lines.length).fill(false);
  for (let i = 0; i < lines.length; i++) {
    const code = codeOf(lines[i]);
    let m = /\\begin\s*\{([^}]+)\}/.exec(code);
    if (m && FROZEN_ENVS.test(m[1])) {
      const end = new RegExp(`\\\\end\\s*\\{${m[1].replace(/\*/g, '\\*')}\\}`);
      let j = i;
      if (!end.test(code.slice(m.index + m[0].length))) { j = i + 1; while (j < lines.length && !end.test(lines[j])) j++; }
      for (let k = i; k <= Math.min(j, lines.length - 1); k++) out[k] = true; i = j; continue;
    }
    // \iffalse … \fi, counting the \if… \fi inside it (user blocks and "Comment out" regions)
    if (/(^|[^\\])\\iffalse(?![A-Za-z])/.test(code)) {
      let d = 0, j = i;
      outer: for (; j < lines.length; j++) {
        const c = j === i ? code.slice(code.indexOf('\\iffalse')) : lines[j];
        for (const t of c.matchAll(/\\(if[A-Za-z@]*|fi)(?![A-Za-z@])/g)) {
          if (t[1] === 'fi') { if (--d === 0) break outer; }
          else if (!/^if(thenelse|boolexpr|toggle|bool|strequal|strempty|blank|defstring|csdef|csundef|def|undef|dimcomp)$/.test(t[1])) d++;
        }
      }
      for (let k = i; k <= Math.min(j, lines.length - 1); k++) out[k] = true; i = j; continue;
    }
  }
  return out;
}
function codeOf(line) { const c = commentAt(line); return c < 0 ? line : line.slice(0, c); }
// \verb|…|, \url{…}, \href{…} inside a line: [from, to) ranges
function inlineProtected(code) {
  const out = [];
  for (const m of code.matchAll(/\\verb\*?(.)/g)) { const e = code.indexOf(m[1], m.index + m[0].length); out.push([m.index, e < 0 ? code.length : e + 1]); }
  for (const m of code.matchAll(/\\(url|href|path|lstinline|mintinline)\s*\{/g)) { let d = 0, i = m.index + m[0].length - 1; for (; i < code.length; i++) { if (code[i] === '\\') { i++; continue; } if (code[i] === '{') d++; else if (code[i] === '}' && --d === 0) break; } out.push([m.index, i + 1]); }
  return out;
}

// ---------------------------------------------------------------- one pass of the line rules
function lineRules(text, on, unit) {
  const counts = {}; const bump = (k, n = 1) => { counts[k] = (counts[k] || 0) + n; };
  let lines = text.split('\n');
  let fz = frozenLines(lines);
  const docAt = lines.findIndex(l => /^\s*\\begin\s*\{document\}/.test(codeOf(l)));
  // tabs, trailing spaces, double spaces, empty formatting (line by line, the code part only)
  let ampEnv = 0, tabEnv = 0;
  lines = lines.map((l, i) => {
    if (fz[i]) return l;
    let code = codeOf(l), com = l.slice(code.length);
    for (const m of code.matchAll(/\\(begin|end)\s*\{([^}]*)\}/g)) {
      const amp = /^(align|alignat|flalign|eqnarray|aligned|alignedat|split|array|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|cases|tabular\*?|tabularx|longtable|tabu|supertabular)\*?$/.test(m[2]);
      if (amp) ampEnv += m[1] === 'begin' ? 1 : -1;
    }
    if (on.tabs && /^[ \t]*\t/.test(code)) { const lead = /^[ \t]*/.exec(code)[0]; code = lead.replace(/\t/g, unit) + code.slice(lead.length); bump('tabs'); }
    if (on.spaces && ampEnv <= 0 && !code.includes('&')) {
      const prot = inlineProtected(code), lead = /^\s*/.exec(code)[0].length;
      const n = code.replace(/(?<=\S)(?<!\\) {2,}(?=\S)/g, (m, at) => (at < lead || prot.some(([a, b]) => at >= a && at < b)) ? m : ' ');
      if (n !== code) { bump('spaces'); code = n; }
    }
    if (on.emptyText) { const n = code.replace(/\\(textbf|textit|emph|textsc|textsf|texttt|textrm|underline|textup|textsl)\s*\{\s*\}/g, ''); if (n !== code) { bump('emptyText'); code = n; } }
    let out = code + com;
    if (on.trailing && /[ \t]+$/.test(out)) { out = out.replace(/[ \t]+$/, ''); bump('trailing'); }
    return out;
  });
  // \begin / \end of display maths and lists on their own lines; \item on its own line inside lists
  if (on.envLines || on.items) {
    const next = []; let listDepth = 0;
    lines.forEach((l, i) => {
      if (fz[i] || i <= docAt) { next.push(l); return; }
      const code = codeOf(l), com = l.slice(code.length), lead = /^\s*/.exec(code)[0];
      if (/\\(newcommand|renewcommand|def|let|newenvironment)/.test(code)) { next.push(l); return; }
      // the points where the line is cut: before \begin{X} / \end{X} with text before them, after them with text after
      const cuts = new Set();
      if (on.envLines) for (const m of code.matchAll(/\\(begin|end)\s*\{([^}]*)\}((?:\s*\[[^\]]*\])?(?:\s*\{[^}]*\})?)/g)) {
        if (!OWNLINE_ENVS.test(m[2]) || inlineProtected(code).some(([a, b]) => m.index >= a && m.index < b)) continue;
        if (code.slice(0, m.index).trim()) cuts.add(m.index);
        let after = m.index + m[0].length;
        const rest = code.slice(after);
        if (m[1] === 'begin') { const lab = /^\s*\\label\s*\{[^}]*\}/.exec(rest); if (lab) after += lab[0].length; }
        if (m[1] === 'begin' && /^(itemize|enumerate|description)$/.test(m[2]) && /^\s*\\item\b/.test(code.slice(after))) cuts.add(after);
        else if (code.slice(after).trim() && !/^\s*%/.test(code.slice(after))) cuts.add(after);
      }
      for (const m of code.matchAll(/\\(begin|end)\s*\{([^}]*)\}/g)) if (LIST_ENVS.test(m[2])) listDepth += m[1] === 'begin' ? 1 : -1;
      if (on.items && listDepth > 0) for (const m of code.matchAll(/\\item(?![A-Za-z])/g)) if (code.slice(0, m.index).trim() && !/\\begin\s*\{[^}]*\}\s*$/.test(code.slice(0, m.index)) && braceDepth(code, m.index) === 0) cuts.add(m.index);
      if (!cuts.size) { next.push(l); return; }
      const at = [...cuts].sort((a, b) => a - b); let prev = 0; const parts = [];
      for (const c of at) { parts.push(code.slice(prev, c)); prev = c; }
      parts.push(code.slice(prev));
      const pieces = parts.map(p => p.trim()).filter(Boolean);
      if (pieces.length < 2) { next.push(l); return; }
      pieces.forEach((p, k) => next.push(lead + p + (k === pieces.length - 1 ? com : '')));
      bump(at.some(c => /^\s*\\item/.test(code.slice(c))) ? 'items' : 'envLines', pieces.length - 1);
    });
    if (next.length !== lines.length) { lines = next; fz = frozenLines(lines); }
  }
  // a blank line before headings (before the comment lines just above it, which belong to it)
  if (on.sections) {
    const next = [];
    lines.forEach((l, i) => {
      if (!fz[i] && i > docAt && docAt >= 0 && HEAD.test(codeOf(l).trim())) {
        let k = next.length; while (k > 0 && /^\s*%/.test(next[k - 1])) k--;
        const above = next[k - 1];
        if (k > 0 && above != null && above.trim() && !/\\begin\s*\{document\}|\\(appendix|maketitle|clearpage|newpage|cleardoublepage)\b/.test(above) && !/\{\s*$/.test(above)) { next.splice(k, 0, ''); bump('sections'); }
      }
      next.push(l);
    });
    if (next.length !== lines.length) { lines = next; fz = frozenLines(lines); }
  }
  // runs of blank lines
  if (on.blank) {
    const next = [];
    lines.forEach((l, i) => { if (!fz[i] && !l.trim() && next.length && !next[next.length - 1].trim() && !fz[i - 1]) { bump('blank'); return; } next.push(l); });
    if (next.length !== lines.length) { lines = next; fz = frozenLines(lines); }
  }
  // indentation by environment depth (document body only; abandoned if the environments do not balance)
  if (on.indent && docAt >= 0) {
    const d0 = lines.findIndex(l => /^\s*\\begin\s*\{document\}/.test(codeOf(l)));
    const want = []; let depth = 0, ok = true, stack = [];
    for (let i = d0 + 1; i < lines.length; i++) {
      if (fz[i]) { want.push(null); continue; }
      const code = codeOf(lines[i]), t = code.trim();
      if (/^\\end\s*\{document\}/.test(t)) { want.push(null); break; }
      let here = depth;
      const toks = [...code.matchAll(/\\(begin|end)\s*\{([^}]*)\}/g)].filter(m => !FROZEN_ENVS.test(m[2]));
      if (toks.length && toks[0].index === code.length - code.trimStart().length && toks[0][1] === 'end') here = depth - 1;
      for (const m of toks) {
        if (m[1] === 'begin') { stack.push(m[2]); depth++; }
        else { if (stack.pop() !== m[2]) ok = false; depth--; }
      }
      if (depth < 0) ok = false;
      want.push(t ? Math.max(0, here) : -1);
    }
    if (ok && depth === 0) {
      want.forEach((d, k) => {
        const i = d0 + 1 + k; if (d == null || i >= lines.length) return;
        if (d < 0) return;     // blank
        const l = lines[i], cur = /^[ \t]*/.exec(l)[0], ind = unit.repeat(d);
        if (cur !== ind) { lines[i] = ind + l.slice(cur.length); bump('indent'); }
      });
    }
  }
  let out = lines.join('\n');
  if (on.final) { const n = out.replace(/\n*$/, '\n'); if (n !== out && out.length) { out = n; bump('final'); } }
  return { text: out, counts };
}
function braceDepth(s, at) { let d = 0; for (let i = 0; i < at; i++) { if (s[i] === '\\') { i++; continue; } if (s[i] === '{') d++; else if (s[i] === '}') d--; } return d; }

// ---------------------------------------------------------------- maths
// display and inline maths outside frozen lines and comments: [{ from, to, bodyFrom, bodyTo, env, display }]
function mathRegions(text) {
  const lines = text.split('\n'), fz = frozenLines(lines);
  // blank frozen lines and comments (same length) so nothing in them is found
  const blanked = lines.map((l, i) => fz[i] ? ' '.repeat(l.length) : codeOf(l) + ' '.repeat(l.length - codeOf(l).length)).join('\n');
  const out = [], taken = [];
  const doc = blanked.search(/\\begin\s*\{document\}/), start = doc < 0 ? 0 : doc;
  const re = new RegExp(`\\\\begin\\{(${MATH_ENVS})(\\*?)\\}([\\s\\S]*?)\\\\end\\{\\1\\2\\}|\\\\\\[([\\s\\S]*?)\\\\\\]|\\$\\$([\\s\\S]*?)\\$\\$`, 'g');
  for (const m of blanked.matchAll(re)) {
    if (m.index < start) continue;
    const env = m[1] ? m[1] + m[2] : m[4] != null ? '\\[' : '$$';
    const bodyFrom = m[1] ? m.index + m[0].indexOf('}') + 1 : m.index + 2, bodyTo = m[1] ? m.index + m[0].lastIndexOf('\\end{') : m.index + m[0].length - 2;
    out.push({ from: m.index, to: m.index + m[0].length, bodyFrom, bodyTo, env, display: true }); taken.push([m.index, m.index + m[0].length]);
  }
  // inline $…$ and \( … \) (not inside display maths, not \$)
  let noDisp = blanked; for (const [a, b] of taken) noDisp = noDisp.slice(0, a) + ' '.repeat(b - a) + noDisp.slice(b);
  for (const m of noDisp.matchAll(/(?<!\\)\$(?!\$)((?:[^$\\]|\\[\s\S])+?)(?<!\\)\$|\\\(([\s\S]*?)\\\)/g)) {
    if (m.index < start || taken.some(([a, b]) => m.index >= a && m.index < b)) continue;
    const open = m[0].startsWith('$') ? 1 : 2;
    out.push({ from: m.index, to: m.index + m[0].length, bodyFrom: m.index + open, bodyTo: m.index + m[0].length - open, env: m[0].startsWith('$') ? '$' : '\\(', display: false });
  }
  return { regions: out.sort((a, b) => a.from - b.from), blanked };
}
// the edits [from, to, insert] of the maths rules, in text positions; never inside comments
function mathEdits(text, on, opts) {
  const { regions, blanked } = mathRegions(text);
  const edits = [], counts = {}; const bump = (k, n = 1) => { counts[k] = (counts[k] || 0) + n; };
  const isComment = (a, b) => text.slice(a, b) !== blanked.slice(a, b);
  for (const r of regions) {
    const whole = blanked.slice(r.from, r.to);
    const local = [];
    // braces that do nothing, and the suggestion \left( … \right) (the equation editor's Clean)
    if (on.eqBraces || on.leftRight) {
      const SAFE = new Set(['emptyScript', 'emptyCmd', 'doubleBraces', 'scriptBraces', 'nestedFont', 'operatorname']);
      for (const g of scanIssues(r.display ? whole : '$' + whole.slice(r.bodyFrom - r.from, r.bodyTo - r.from) + '$', !!opts.autoSize)) {
        const kind = g.kind;
        const want = (SAFE.has(kind) && on.eqBraces) || (kind === 'loneBraces' && on.eqBraces) || (kind === 'leftRight' && on.leftRight);
        if (!want) continue;
        const shift = r.display ? r.from : r.bodyFrom - 1;
        for (const it of g.items) {
          if (kind === 'loneBraces') { const inner = it.edits.length === 2 ? blanked.slice(shift + it.edits[0][1], shift + it.edits[1][0]).trim() : ''; if (!/^[A-Za-z0-9]$/.test(inner)) continue; }
          const es = it.edits.map(([a, b, rep]) => [a + shift, b + shift, rep]);
          if (es.some(([a, b]) => isComment(a, b))) continue;
          local.push({ es, k: kind === 'leftRight' ? 'leftRight' : 'eqBraces' });
        }
      }
    }
    if (on.mathlive) {
      for (const m of whole.matchAll(/\\m(left|right)(?![A-Za-z])/g)) local.push({ es: [[r.from + m.index, r.from + m.index + m[0].length, '\\' + m[1]]], k: 'mathlive' });
      for (const m of whole.matchAll(/\\placeholder(?:\[[^\]]*\])?\{\}/g)) local.push({ es: [[r.from + m.index, r.from + m.index + m[0].length, '']], k: 'mathlive' });
    }
    if (on.oldFonts) {
      for (const m of whole.matchAll(/\\mbox(?![A-Za-z])/g)) local.push({ es: [[r.from + m.index, r.from + m.index + m[0].length, '\\text']], k: 'oldFonts' });
      for (const m of whole.matchAll(/\{\s*\\(rm|bf|it|sf|tt|cal)(?![A-Za-z])\s*([^{}]*)\}/g)) local.push({ es: [[r.from + m.index, r.from + m.index + m[0].length, `\\math${m[1]}{${m[2].trim()}}`]], k: 'oldFonts' });
      for (const m of whole.matchAll(/\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\\over(?![A-Za-z])([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)) if (!/\\over(?![A-Za-z])/.test(m[2])) local.push({ es: [[r.from + m.index, r.from + m.index + m[0].length, `\\frac{${m[1].trim()}}{${m[2].trim()}}`]], k: 'oldFonts' });
    }
    if (r.display && on.dollars && r.env === '$$') local.push({ es: [[r.from, r.from + 2, '\\['], [r.to - 2, r.to, '\\]']], k: 'dollars' });
    if (r.display && on.eqnarray && /^eqnarray\*?$/.test(r.env)) {
      const name = r.env.replace('eqnarray', 'align'), b0 = r.from + whole.indexOf('}') + 1;
      const es = [[r.from, b0, `\\begin{${name}}`], [r.bodyTo, r.to, `\\end{${name}}`]];
      for (const m of whole.slice(b0 - r.from, r.bodyTo - r.from).matchAll(/&\s*(=|<|>|\\[A-Za-z]+)\s*&/g)) es.push([b0 + m.index, b0 + m.index + m[0].length, `&${m[1]} `]);
      local.push({ es, k: 'eqnarray' });
    }
    // \label right after \begin{equation}
    if (r.display && on.eqLabel && r.env === 'equation') {
      const body = text.slice(r.bodyFrom, r.bodyTo), m = /\\label\s*\{[^}]*\}/.exec(blanked.slice(r.bodyFrom, r.bodyTo));
      if (m && body.slice(0, m.index).trim()) {
        const a = r.bodyFrom + m.index, b = a + m[0].length;
        // take the label out with the spaces before it, and put it after \begin{equation}
        let a2 = a; while (a2 > r.bodyFrom && / /.test(text[a2 - 1])) a2--;
        local.push({ es: [[r.bodyFrom, r.bodyFrom, m[0]], [a2, b, '']], k: 'eqLabel' });
      }
    }
    // keep the edits of this region that do not overlap
    for (const it of local) {
      if (it.es.some(([a, b]) => edits.some(([x, y]) => a < y && b > x || (a === b && a > x && a < y)))) continue;
      it.es.forEach(e => edits.push(e)); bump(it.k);
    }
  }
  return { edits, counts };
}
// rows, spacing and & columns of display maths: rewritten line by line (each line's code part only)
function mathLines(text, on) {
  const counts = {}; const bump = (k, n = 1) => { counts[k] = (counts[k] || 0) + n; };
  if (!on.alignRows && !on.eqSpacing && !on.alignAmp) return { text, counts };
  const { regions } = mathRegions(text);
  let out = text;
  for (const r of regions.filter(x => x.display).sort((a, b) => b.from - a.from)) {
    // whole lines only: the region must start and end its lines
    const ls = out.lastIndexOf('\n', r.from - 1) + 1, le0 = out.indexOf('\n', r.to), le = le0 < 0 ? out.length : le0;
    if (out.slice(ls, r.from).trim() || codeOf(out.slice(r.to, le)).trim()) continue;
    let lines = out.slice(ls, le).split('\n');
    if (lines.length < 3) continue;     // \begin{…} … \end{…} on separate lines (envLines does that first)
    const envName = (/^\s*\\begin\{([^}]*)\}/.exec(lines[0]) || [])[1] || '';
    const first = lines[0], last = lines[lines.length - 1];
    let body = lines.slice(1, -1);
    if (body.some(l => FROZEN_ENVS.test(((/\\begin\{([^}]*)\}/.exec(l)) || [])[1] || ''))) continue;
    // one row per line (align and the like); \label, \nonumber, \notag, \tag at the end of their row
    if (on.alignRows && ROWS_ENVS.test(envName)) {
      const nb = [];
      for (const l of body) {
        const code = codeOf(l), com = l.slice(code.length), lead = /^\s*/.exec(code)[0];
        const rows = splitTop(code);
        if (rows.length > 1 && rows.slice(1).some(x => x.text.trim())) { rows.forEach((x, k) => { const t = x.text.trim() + x.end; if (t.trim()) nb.push(lead + t.trim() + (k === rows.length - 1 ? com : '')); }); bump('alignRows', rows.length - 1); }
        else nb.push(l);
      }
      // the extras of a row at its end
      body = nb.map(l => {
        const code = codeOf(l), com = l.slice(code.length);
        const m = /^(\s*)([\s\S]*?)(\s*\\\\(?:\[[^\]]*\])?)?\s*$/.exec(code); if (!m) return l;
        const row = m[2], ex = [...row.matchAll(/\\(?:label\s*\{[^}]*\}|nonumber(?![A-Za-z])|notag(?![A-Za-z])|tag\*?\s*\{[^}]*\})/g)];
        if (!ex.length) return l;
        const rest = row.replace(/\s*\\(?:label\s*\{[^}]*\}|nonumber(?![A-Za-z])|notag(?![A-Za-z])|tag\*?\s*\{[^}]*\})/g, '').trim();
        const n = m[1] + rest + ' ' + ex.map(x => x[0]).join(' ') + (m[3] ? ' ' + m[3].trim() : '');
        if (!rest || n === code) return l;
        bump('alignRows'); return n + com;
      });
    }
    // spacing: one space around = and relations, around binary + − at the top level; runs of spaces collapsed
    if (on.eqSpacing) body = body.map(l => {
      const code = codeOf(l), com = l.slice(code.length); if (!code.trim()) return l;
      const n = spaceRow(code); if (n !== code) { bump('eqSpacing'); return n + com; } return l;
    });
    // & markers in one column
    if (on.alignAmp && AMP_ENVS.test(envName) && !/^eqnarray/.test(envName)) {
      const rows = body.map(l => { const code = codeOf(l); return { l, code, com: l.slice(code.length), lead: /^\s*/.exec(code)[0], cells: splitAmp(code.trim()) }; });
      const withAmp = rows.filter(x => x.cells && x.cells.length > 1);
      if (withAmp.length >= 2 && withAmp.every(x => x.lead === withAmp[0].lead)) {
        const ncol = Math.max(...withAmp.map(x => x.cells.length));
        const w = []; for (let k = 0; k < ncol - 1; k++) w[k] = Math.max(...withAmp.filter(x => x.cells.length > k + 1).map(x => x.cells[k].length));
        if (w[0] <= 40) body = rows.map(x => {
          if (!x.cells || x.cells.length < 2) return x.l;
          const n = x.lead + x.cells.map((c, k) => k < x.cells.length - 1 ? (k ? c + ' &' : c.padEnd(w[0]) + ' &') : c).join('').replace(/& (?=[=<>]|\\(?:le|ge|leq|geq|neq|approx|equiv|sim|propto|to)\b)/g, '&') + x.com;
          if (n !== x.l) { bump('alignAmp'); return n.replace(/[ \t]+$/, ''); } return x.l;
        });
      }
    }
    const next = [first, ...body, last].join('\n');
    if (next !== out.slice(ls, le)) out = out.slice(0, ls) + next + out.slice(le);
  }
  return { text: out, counts };
}
// a line split at top-level \\ (with its optional [..]): [{ text, end }]
function splitTop(code) {
  const out = []; let d = 0, env = 0, last = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '\\') {
      if (code.startsWith('\\begin', i)) env++; else if (code.startsWith('\\end', i)) env--;
      else if (code[i + 1] === '\\' && d === 0 && env === 0) { let j = i + 2; if (code[j] === '*') j++; const o = /^\s*\[[^\]]*\]/.exec(code.slice(j)); if (o) j += o[0].length; out.push({ text: code.slice(last, i), end: ' ' + code.slice(i, j).trim() }); last = j; i = j - 1; continue; }
      i++; continue;
    }
    if (c === '{') d++; else if (c === '}') d--;
  }
  out.push({ text: code.slice(last), end: '' });
  return out;
}
// the cells of a row at top-level & (null if the row has nested environments with & of their own)
function splitAmp(code) {
  if (/\\begin\s*\{/.test(code)) return null;
  const cells = []; let d = 0, last = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '\\') { i++; continue; }
    if (c === '{') d++; else if (c === '}') d--;
    else if (c === '&' && d === 0) { cells.push(code.slice(last, i).trim()); last = i + 1; }
  }
  cells.push(code.slice(last).trim());
  return cells;
}
// one row (one line of code) of display maths: spaces around relations and binary + −, runs collapsed
const RELS = /^(?:=|<|>|\\(?:leq|geq|le|ge|neq|ne|approx|equiv|sim|simeq|propto|coloneqq|eqqcolon|Rightarrow|Leftarrow|Leftrightarrow|iff|implies|ll|gg)(?![A-Za-z]))/;
function spaceRow(code) {
  const lead = /^\s*/.exec(code)[0]; let s = code.slice(lead.length);
  // protected: text-like arguments, and everything inside braces (scripts, \frac arguments) keeps its own spacing
  let out = '', d = 0, prevTok = '';
  const isOperand = (t) => /[A-Za-z0-9})\]|'!]$/.test(t) && !/\\(left|right|big|Big|bigg|Bigg)[lrm]?$/.test(t) && !/^\\(cdot|times|pm|mp|div|quad|qquad|,|;|:|!)$/.test(t);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      const w = /^\\([A-Za-z]+|.)/.exec(s.slice(i))[0];
      if (d === 0 && RELS.test(s.slice(i)) && w !== '\\\\') { out = out.replace(/ +$/, '') + (out && !/[&{(\[]$/.test(out) ? ' ' : '') + w + ' '; i += w.length - 1; while (s[i + 1] === ' ') i++; prevTok = w; continue; }
      out += w; i += w.length - 1; if (/^\\[A-Za-z]+$/.test(w) || w === '\\\\') prevTok = w; else prevTok = w; continue;
    }
    if (c === '{') { d++; out += c; prevTok = c; continue; }
    if (c === '}') { d--; out += c; prevTok = c; continue; }
    if (d === 0 && (c === '=' || c === '<' || c === '>') && s[i + 1] !== '=') {
      out = out.replace(/ +$/, ''); const amp = /&$/.test(out);
      out += (out && !amp && !/[{(\[]$/.test(out) ? ' ' : '') + c + ' '; while (s[i + 1] === ' ') i++; prevTok = c; continue;
    }
    if (d === 0 && (c === '+' || c === '-') && isOperand(prevTok) && s.slice(i + 1).trim() && !/^\s*[)\]}&]/.test(s.slice(i + 1))) {
      out = out.replace(/ +$/, '') + ' ' + c + ' '; while (s[i + 1] === ' ') i++; prevTok = c; continue;
    }
    if (c === ' ') {
      // runs of spaces become one, except the padding before an & (the column of &)
      let j = i; while (s[j + 1] === ' ') j++;
      if (s[j + 1] === '&') { out += s.slice(i, j + 1); i = j; continue; }
      if (!out.endsWith(' ')) out += ' '; i = j; continue;
    }
    out += c; if (c !== ' ') prevTok = c;
  }
  return lead + out.replace(/ +$/, '');
}

// ---------------------------------------------------------------- text suggestions (line by line, outside maths)
function textEdits(text, on) {
  const counts = {}, edits = [];
  if (!on.dots && !on.quotes && !on.tilde) return { edits, counts };
  const { regions, blanked } = mathRegions(text);
  const inMath = (a) => regions.some(r => a >= r.bodyFrom && a < r.bodyTo);
  const doc = Math.max(0, blanked.search(/\\begin\s*\{document\}/));
  const lines = text.split('\n'), fz = frozenLines(lines);
  let pos = 0;
  lines.forEach((l, li) => {
    const code = codeOf(l), at0 = pos; pos += l.length + 1;
    if (fz[li] || at0 < doc) return;
    const prot = inlineProtected(code), bad = (i) => prot.some(([a, b]) => i >= a && i < b);
    if (on.dots) for (const m of code.matchAll(/(?<!\.)\.\.\.(?!\.)/g)) if (!bad(m.index)) { edits.push([at0 + m.index, at0 + m.index + 3, inMath(at0 + m.index) ? '\\dots ' : '\\dots{}']); counts.dots = (counts.dots || 0) + 1; }
    if (on.quotes) for (const m of code.matchAll(/(^|[\s(\[{])"([^"\n]+)"(?=[\s.,;:!?)\]}]|$)/g)) { const a = at0 + m.index + m[1].length; if (bad(a - at0) || inMath(a)) continue; edits.push([a, a + m[0].length - m[1].length, '``' + m[2] + "''"]); counts.quotes = (counts.quotes || 0) + 1; }
    if (on.tilde) for (const m of code.matchAll(/([A-Za-z.,)]) +(\\(?:ref|eqref|cref|Cref|autoref|cite[a-z]*)\*?(?:\[[^\]]*\])*\{)/g)) { const a = at0 + m.index + 1; if (bad(m.index) || inMath(a)) continue; edits.push([a, a + m[0].length - 1 - m[2].length, '~']); counts.tilde = (counts.tilde || 0) + 1; }
  });
  return { edits, counts };
}

const applyEdits = (text, edits) => { let out = text; for (const [a, b, rep] of [...edits].sort((x, y) => y[0] - x[0] || y[1] - x[1])) out = out.slice(0, a) + rep + out.slice(b); return out; };

// ---------------------------------------------------------------- the cleaner
export function cleanCode(text, opts = {}) {
  const on = { ...DEFAULTS, ...(opts.rules || {}) }, unit = ' '.repeat(opts.indent || 2);
  const counts = {}; const add = (c) => { for (const [k, v] of Object.entries(c)) counts[k] = (counts[k] || 0) + v; };
  let out = text;
  if (on.packages && opts.tidy) { const r = opts.tidy(out); if (r && r.text !== out) { out = r.text; counts.packages = (r.notes || []).length || 1; } }
  // several passes: one rule can give another something to do (a row split, then its spacing and its &)
  for (let pass = 0; pass < 4; pass++) {
    const before = out;
    let r = lineRules(out, on, unit); out = r.text; add(r.counts);
    let e = mathEdits(out, on, opts); out = applyEdits(out, e.edits); add(e.counts);
    if (pass === 0) { const t = textEdits(out, on); out = applyEdits(out, t.edits); add(t.counts); }
    r = mathLines(out, on); out = r.text; add(r.counts);
    r = lineRules(out, on, unit); out = r.text; add(r.counts);
    if (out === before) break;
  }
  return { text: out, counts };
}

// one display equation, as the visual editor writes it on Done: the equation rules and its own indentation only
const EQ_RULES = Object.fromEntries(RULES.map(r => [r.id, r.on && (r.group === 'Equations' || ['indent', 'trailing', 'envLines'].includes(r.id))]));
export function cleanEquation(src, opts = {}) {
  const pre = '\\begin{document}\n', post = '\n\\end{document}\n';
  const r = cleanCode(pre + src + post, { ...opts, rules: { ...Object.fromEntries(RULES.map(x => [x.id, false])), ...EQ_RULES } });
  if (!r.text.startsWith(pre) || !r.text.endsWith(post)) return src;
  return r.text.slice(pre.length, r.text.length - post.length);
}

// ---------------------------------------------------------------- line diff (Myers) and hunks
export function lineDiff(aText, bText) { return seqDiff(aText.split('\n'), bText.split('\n')); }
// the changes that turn a into b, character by character ([{ from, to, insert }], positions in a), so an editor's
// undo history and cursor map through them (one big replacement would lose both)
export function charChanges(a, b) {
  const A = [...a], B = [...b], hs = seqDiff(A, B);
  const off = []; let k = 0; for (let i = 0; i <= A.length; i++) { off.push(k); if (i < A.length) k += A[i].length; }
  return hs.map(x => ({ from: off[x.a0], to: off[x.a1], insert: B.slice(x.b0, x.b1).join('') }));
}
export function seqDiff(a, b) {
  const n = a.length, m = b.length, max = n + m;
  const v = new Map([[1, 0]]), trace = [];
  let found = false;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1))) ? (v.get(k + 1) ?? 0) : (v.get(k - 1) ?? 0) + 1;
      let y = x - k; while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v.set(k, x); if (x >= n && y >= m) { found = true; break; }
    }
    if (d > 4000) return [{ a0: 0, a1: n, b0: 0, b1: m }];     // too different: one hunk
  }
  // walk back to get the edit script as pairs of equal lines
  const eq = []; let x = n, y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const vv = trace[d], k = x - y;
    const prevK = (k === -d || (k !== d && (vv.get(k - 1) ?? -1) < (vv.get(k + 1) ?? -1))) ? k + 1 : k - 1;
    const px = vv.get(prevK) ?? 0, py = px - prevK;
    while (x > px && y > py) { eq.push([x - 1, y - 1]); x--; y--; }
    if (d > 0) { x = px; y = py; }
  }
  while (x > 0 && y > 0) { eq.push([x - 1, y - 1]); x--; y--; }
  eq.reverse();
  const hunks = []; let ia = 0, ib = 0;
  for (const [ea, eb] of [...eq, [n, m]]) { if (ea > ia || eb > ib) hunks.push({ a0: ia, a1: ea, b0: ib, b1: eb }); ia = ea + 1; ib = eb + 1; }
  return hunks;
}
export function applyHunks(aText, bText, hunks, keep) {
  const a = aText.split('\n'), b = bText.split('\n'), out = []; let ia = 0;
  hunks.forEach((h, i) => { out.push(...a.slice(ia, h.a0)); out.push(...(keep(i, h) ? b.slice(h.b0, h.b1) : a.slice(h.a0, h.a1))); ia = h.a1; });
  out.push(...a.slice(ia));
  return out.join('\n');
}

// ---------------------------------------------------------------- reported only
export function report(files) {
  const notes = [], tex = files.filter(f => /\.(tex|sty|cls)$/i.test(f.path) && typeof f.text === 'string');
  const all = tex.map(f => f.text.replace(/(^|[^\\])%.*$/gm, '$1')).join('\n');
  for (const f of tex) {
    const lineOf = (i) => f.text.slice(0, i).split('\n').length;
    for (const m of f.text.matchAll(/\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator)\*?\s*\{?\s*(\\[A-Za-z]+)/g)) {
      const name = m[1], uses = (all.match(new RegExp(name.replace('\\', '\\\\') + '(?![A-Za-z])', 'g')) || []).length;
      if (uses <= 1) notes.push({ file: f.path, line: lineOf(m.index), message: `${name} is defined but never used` });
    }
    for (const m of f.text.matchAll(/\\label\s*\{([^}]+)\}/g)) {
      const k = m[1]; if (!new RegExp(`\\\\[A-Za-z]*ref\\*?\\s*\\{[^}]*\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(all)) notes.push({ file: f.path, line: lineOf(m.index), message: `the label ${k} is never referred to` });
    }
  }
  return notes;
}
