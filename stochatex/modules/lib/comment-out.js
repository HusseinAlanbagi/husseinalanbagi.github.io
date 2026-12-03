// Commenting out parts of a paper (round 12): the part is wrapped in two marker lines,
//   \iffalse % stochatex: commented out
//   …the text, untouched…
//   \fi % stochatex: end of commented out
// so nothing inside changes and "Bring it back" removes exactly the two lines. The range is first widened so that it
// never cuts an environment (an equation, a list, a table …) in half. Pure functions on the text; the editor applies them.
export const BEGIN = '\\iffalse % stochatex: commented out';
export const END = '\\fi % stochatex: end of commented out';
const BEGIN_RE = /^[ \t]*\\iffalse[ \t]*%[ \t]*stochatex: commented out[^\n]*$/gm;
const END_RE = /^[ \t]*\\fi[ \t]*%[ \t]*stochatex: end of commented out[^\n]*$/m;

// the text with comments blanked (same length), so \begin in a comment does not count
const noComments = (s) => s.replace(/(^|[^\\])(%[^\n]*)/g, (m, a, c) => a + ' '.repeat(c.length));
const lineStart = (s, i) => s.lastIndexOf('\n', i - 1) + 1;
const lineEnd = (s, i) => { const e = s.indexOf('\n', i); return e < 0 ? s.length : e; };

// every environment pair (except document), as { name, b: index of \begin, e: index just after \end{…} }
export function envPairs(text) {
  const s = noComments(text), out = [], st = [];
  for (const m of s.matchAll(/\\(begin|end)\s*\{([^}]*)\}/g)) {
    if (m[2] === 'document') continue;
    if (m[1] === 'begin') st.push({ name: m[2], b: m.index });
    else { for (let k = st.length - 1; k >= 0; k--) if (st[k].name === m[2]) { out.push({ name: m[2], b: st[k].b, e: m.index + m[0].length }); st.length = k; break; } }
  }
  return out;
}
const WHOLE_ENVS = /^(equation|align|alignat|flalign|gather|multline|eqnarray|displaymath|math|split|aligned|alignedat|gathered|cases|array|[pbvBV]?matrix|smallmatrix|tabular\*?|tabularx|tabulary|longtable|tikzpicture|picture)\*?$/;
// [from, to) widened to whole lines and until no environment is cut in half
export function snap(text, from, to) {
  const pairs = envPairs(text);
  let a = lineStart(text, from), b = lineEnd(text, Math.max(from, to - 1 < from ? from : to - 1));
  for (let guard = 0; guard < 50; guard++) {
    let moved = false;
    for (const p of pairs) {
      const inA = p.b < a && a < p.e, inB = p.b < b && b < p.e;   // the range starts / ends inside this environment
      if (inA && inB) { if (!WHOLE_ENVS.test(p.name)) continue; const na = lineStart(text, p.b), nb = lineEnd(text, p.e - 1); if (na !== a || nb !== b) { a = na; b = nb; moved = true; } }   // inside maths or a table: take it whole (rows cannot be left out on their own); inside a list or a theorem, lines can
      else if (inA) { a = lineStart(text, p.b); moved = true; }
      else if (inB) { b = lineEnd(text, p.e - 1); moved = true; }
    }
    if (!moved) break;
  }
  return { from: a, to: b };
}
const bodyBounds = (text) => {
  const s = noComments(text), bd = /\\begin\s*\{document\}/.exec(s), ed = /\\end\s*\{document\}/.exec(s);
  return { start: bd ? lineEnd(text, bd.index) + 1 : 0, end: ed ? lineStart(text, ed.index) : text.length };
};
// where "to the end" stops: before \end{document}, and (keepBib) before the reference list, (keepAppendix) before \appendix
export function endOfPaper(text, after, { keepBib = true, keepAppendix = false } = {}) {
  const s = noComments(text), { end } = bodyBounds(text); let stop = end;
  const look = (re) => { re.lastIndex = after; const m = re.exec(s); if (m && m.index < stop) stop = lineStart(text, m.index); };
  if (keepBib) { look(/\\bibliography\s*\{|\\printbibliography\b|\\begin\s*\{thebibliography\}|\\bibliographystyle\s*\{/g); }
  if (keepAppendix) look(/\\appendix\b/g);
  return stop;
}
// the start of the paragraph around pos (after the previous blank line)
// (a heading, \begin, \end or \item line ends a paragraph too)
const BLOCK_LINE = /^\s*\\(part|chapter|(sub)*section|paragraph|begin|end|item|\[|\])\b/;
const paraStart = (text, pos) => { let a = lineStart(text, pos); if (BLOCK_LINE.test(text.slice(a, lineEnd(text, a)))) return a; while (a > 0) { const p = lineStart(text, a - 1), l = text.slice(p, a - 1); if (!l.trim() || BLOCK_LINE.test(l)) break; a = p; } return a; };
export const paraEnd = (text, pos) => { let b = lineEnd(text, pos); while (b < text.length) { const n = lineEnd(text, b + 1), l = text.slice(b + 1, n); if (!l.trim() || BLOCK_LINE.test(l)) break; b = n; } return b; };
// the section (or subsection …) around pos, up to the next heading of the same or a higher level
const LEVELS = ['part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph'];
function headingSpan(text, pos, level) {
  const s = noComments(text), lv = LEVELS.indexOf(level);
  const heads = [...s.matchAll(/\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*[[{]/g)].map(m => ({ i: m.index, lv: LEVELS.indexOf(m[1]) }));
  const own = heads.filter(x => x.i <= pos && x.lv === lv).pop(); if (!own) return null;
  const next = heads.find(x => x.i > own.i && x.lv <= lv);
  const { end } = bodyBounds(text);
  const stop = Math.min(next ? next.i : end, endOfPaper(text, own.i, { keepBib: true }));
  return { from: lineStart(text, own.i), to: lineEnd(text, Math.max(own.i, stop - 1)) };
}
const INNER_ENVS = /^(tabular\*?|tabularx|tabulary|longtable|center|flushleft|flushright|cases|dcases|aligned|alignedat|split|gathered|multlined|array|[pbvBV]?matrix|smallmatrix|minipage|subfigure|subtable|threeparttable|tablenotes|adjustbox|resizebox)$/;
// the body of the document: [start, end)
export function body(text) { return bodyBounds(text); }
// a reason the range cannot be wrapped in \iffalse … \fi, or null: TeX skips the part token by token, so an \if or \fi
// inside a verbatim block (or \verb, or a comment environment) would end the skipping too early, and a range that
// cuts an \if … \fi in half would unbalance it
export function unsafe(text, r) {
  const part = noComments(text.slice(r.from, r.to));
  const IFS = /\\(if[a-zA-Z@]*|fi|else|or)(?![a-zA-Z@])/g;
  const NOT_IF = /^if(thenelse|boolexpr|toggle|bool|strequal|strempty|blank|defstring|csdef|csundef|def|undef|dimcomp|numcomp|stringequal)$/;
  const verb = /\\begin\s*\{(verbatim\*?|Verbatim\*?|BVerbatim|LVerbatim|lstlisting|minted|comment|alltt|filecontents\*?)\}([\s\S]*?)\\end\s*\{\1\}|\\verb\*?(.)[^\n]*?\3/g;
  for (const m of part.matchAll(verb)) {
    const inner = m[0];
    if ([...inner.matchAll(IFS)].some(x => !NOT_IF.test(x[1]))) { const line = text.slice(0, r.from + m.index).split('\n').length; return `line ${line} has a ${m[1] ? m[1] + ' block' : '\\verb'} with \\if or \\fi in it, which \\iffalse cannot skip`; }
  }
  let d = 0;
  for (const x of part.replace(verb, ' ').replace(/\\(newif|let|def|newcommand|renewcommand|providecommand)\s*\{?\s*\\if[a-zA-Z@]*/g, ' ').matchAll(IFS)) { if (x[1] === 'fi') d--; else if (x[1] !== 'else' && x[1] !== 'or' && !NOT_IF.test(x[1])) d++; if (d < 0) break; }
  if (d !== 0) return 'it would cut an \\if … \\fi in half';
  return null;
}
// the range for a scope: 'end' | 'above' | 'section' | 'subsection' | 'paragraph' | 'env' | 'selection'
export function rangeFor(text, scope, sel, opts = {}) {
  const pos = sel.from, { start } = bodyBounds(text);
  let r = null;
  if (scope === 'end') { const a = Math.max(start, paraStart(text, pos)); const stop = endOfPaper(text, a, opts); if (stop > a) r = { from: a, to: Math.max(a, stop - 1) }; }
  else if (scope === 'above') { const a = start, b = paraStart(text, pos); if (b > a) r = { from: a, to: b - 1 }; }
  else if (scope === 'section' || scope === 'subsection') r = headingSpan(text, pos, scope);
  else if (scope === 'paragraph') { if (!text.slice(lineStart(text, pos), lineEnd(text, pos)).trim()) return null; r = { from: paraStart(text, pos), to: paraEnd(text, pos) }; }   // a blank line is no paragraph
  else if (scope === 'env') {
    // the smallest block around the cursor: an equation, a list, a table or figure (not the tabular or the cases inside it)
    const all = envPairs(text).filter(x => x.b <= pos && x.e >= pos).sort((x, y) => (x.e - x.b) - (y.e - y.b));
    const p = all.find(x => !INNER_ENVS.test(x.name)) || all[0]; if (p) r = { from: p.b, to: p.e };
  }
  else if (scope === 'selection') r = sel.to > sel.from ? { from: sel.from, to: sel.to } : null;
  if (!r) return null;
  const sn = snap(text, r.from, r.to + 1);
  if (sn.to < sn.from || !text.slice(sn.from, sn.to).trim()) return null;
  return sn;
}
// the changes that wrap [from, to] (whole lines) in the markers
export function wrapChanges(text, r) {
  const a = lineStart(text, r.from), b = lineEnd(text, r.to);
  return [{ from: a, insert: BEGIN + '\n' }, { from: b, insert: '\n' + END }];
}
// our commented-out regions: { from (start of the \iffalse line), to (end of the \fi line), inner: [from, to], lines }
export function regions(text) {
  const out = [];
  for (const m of text.matchAll(BEGIN_RE)) {
    const a = m.index, rest = text.slice(a + m[0].length), e = END_RE.exec(rest); if (!e) continue;
    const endAt = a + m[0].length + e.index, to = endAt + e[0].length;
    out.push({ from: a, to, innerFrom: a + m[0].length + 1, innerTo: Math.max(a + m[0].length + 1, endAt - 1), lines: text.slice(a + m[0].length + 1, endAt).split('\n').length - 1 });
  }
  return out;
}
// the changes that remove the markers of the region around pos (or the region starting at pos)
export function unwrapChanges(text, pos) {
  const r = regions(text).find(x => pos >= x.from && pos <= x.to); if (!r) return null;
  const endLine = lineStart(text, r.to);
  return [{ from: r.from, to: Math.min(text.length, r.from + text.slice(r.from).indexOf('\n') + 1) }, { from: Math.max(0, endLine - 1), to: r.to }];
}
// labels defined inside [from, to] and how often other text refers to them
export function refsInto(text, r, otherTexts = []) {
  const inner = text.slice(r.from, r.to), labels = [...inner.matchAll(/\\label\s*\{([^}]*)\}/g)].map(m => m[1].trim());
  if (!labels.length) return { labels: [], count: 0, where: [] };
  const outside = text.slice(0, r.from) + '\n' + text.slice(r.to);
  let count = 0; const where = [];
  for (const t of [outside, ...otherTexts]) for (const m of t.matchAll(/\\[a-zA-Z]*ref\*?\s*\{([^}]*)\}/g)) for (const k of m[1].split(',')) if (labels.includes(k.trim())) { count++; where.push(k.trim()); }
  return { labels, count, where };
}
