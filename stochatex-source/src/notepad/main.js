// The Dynare notepad (stochatex/dynare/): a light editor for .mod files, separate from the paper.
// Files: a linked MATLAB folder (Chrome / Edge; Ctrl+S writes the file in place), a single file opened from the
// computer, or a .mod file of a StochaTeX project (read and saved through the StochaTeX tab, over a
// BroadcastChannel). Unsaved text is kept in the browser, so a closed tab loses nothing.
// The checks, colours and autocomplete come from ../../stochatex/dynare/lib (plain modules, tested in Node).
import { EditorState, Compartment, StateEffect, StateField, RangeSetBuilder, EditorSelection } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, Decoration, WidgetType, hoverTooltip, highlightSpecialChars, rectangularSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment, indentLess } from '@codemirror/commands';
import { StreamLanguage, syntaxHighlighting, HighlightStyle, bracketMatching, indentOnInput, indentService, indentUnit, codeFolding, foldEffect, unfoldEffect, foldedRanges } from '@codemirror/language';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, snippetCompletion, acceptCompletion, startCompletion } from '@codemirror/autocomplete';
import { linter, lintGutter, forceLinting, nextDiagnostic, setDiagnostics } from '@codemirror/lint';
import { highlightSelectionMatches } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import { findBar } from '../findbar.js';
import { h, icon, modal, toast, menu, promptBox, confirmBox, download } from '../ui.js';
import { lintMod, contextAt, tokenize, commentsToLongNames, headerTemplate, parseHeader } from '../../../stochatex/dynare/lib/mod-lint.js';
import { BLOCKS, DECLS, COMMANDS, FUNCTIONS, SHOCK_WORDS, PRIORS } from '../../../stochatex/dynare/lib/dynare-words.js';
import { parseMod, makePrinter } from '../../../stochatex/modules/lib/dynare.js';

const $ = (id) => document.getElementById(id);
const MOD = /Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘' : 'Ctrl';
const prefs = {
  get(k, d) { try { const v = localStorage.getItem('tb:dynpad:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tb:dynpad:' + k, JSON.stringify(v)); } catch {} },
};
// ---- a small key-value store in IndexedDB (folder handles, open tabs, unsaved text) --------------------------
let dbp = null;
const db = () => dbp ||= new Promise((res, rej) => { const r = indexedDB.open('stochatex-dynare', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const kv = {
  async get(k) { try { const d = await db(); return await new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); } catch { return undefined; } },
  async set(k, v) { try { const d = await db(); await new Promise((res, rej) => { const tx = d.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error); }); } catch (e) { console.warn('notepad store', e); } },
  async del(k) { try { const d = await db(); await new Promise((res) => { const tx = d.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); tx.oncomplete = tx.onerror = tx.onabort = res; }); } catch {} },
};

// ---- theme: the same setting as StochaTeX's Appearance ---------------------------------------------------------
const LIGHT = { '--bg': '#edf0f4', '--panel': '#f7f8fa', '--panel-2': '#e9edf2', '--paper': '#ffffff', '--line': '#dfe4ea', '--line-2': '#c8d0da' };
const DARK = { '--bg': '#0f1318', '--panel': '#151a21', '--panel-2': '#1f2630', '--paper': '#1a2029', '--line': '#272f3a', '--line-2': '#37414f' };
const hex = (c) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, x) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * x).toString(16).padStart(2, '0')).join('');
function applyTheme() {
  const read = (k, d) => { try { const v = localStorage.getItem('tb:m:dark-mode:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const s = read('theme', 'system'), dark = s === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : s === 'dark';
  const root = document.documentElement; root.dataset.theme = dark ? 'dark' : 'light';
  const b = read('bright', 100), x = (100 - b) / 100;
  for (const [k, v] of Object.entries(dark ? DARK : LIGHT)) { if (b >= 100) root.style.removeProperty(k); else root.style.setProperty(k, dark ? mix(v, '#000000', x * 0.9) : mix(v, k === '--paper' ? '#ece6da' : '#c9c3b6', x * 0.85)); }
}
applyTheme();
// how strong comments look: light, medium (the default) or dark; italic or not
function applyComments() { const r = document.documentElement; r.dataset.comment = prefs.get('comments', 'medium'); r.dataset.commentItalic = String(prefs.get('commentItalic', true)); }
applyComments();
addEventListener('storage', (e) => { if (e.key && e.key.startsWith('tb:m:dark-mode:')) applyTheme(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

// ---- colouring: the words of Dynare (a stream mode); declared names are coloured by type on top ---------------
const STMT_WORDS = new Set([...Object.keys(BLOCKS), ...Object.keys(DECLS), ...Object.keys(COMMANDS), 'end', ...SHOCK_WORDS]);
const OPT_HOLDERS = new Set([...Object.keys(COMMANDS), ...Object.keys(BLOCKS), ...Object.keys(DECLS)]);
const modMode = {
  name: 'dynare',
  startState: () => ({ comment: false, start: true, opt: 0, expectOpt: false, holder: false }),
  copyState: (s) => ({ ...s }),
  token(stream, st) {
    if (st.comment) { if (stream.skipTo('*/')) { stream.match('*/'); st.comment = false; } else stream.skipToEnd(); return 'comment'; }
    if (stream.sol() && stream.match(/^\s*@#\s*\w*/)) { stream.skipToEnd(); return 'meta'; }
    if (stream.eatSpace()) return null;
    if (stream.match('//') || stream.match('%')) { stream.skipToEnd(); return 'comment'; }
    if (stream.match('/*')) { st.comment = true; return 'comment'; }
    if (stream.match(/^@\{[^}]*\}?/)) return 'meta';
    if (stream.match(/^'[^'\n]*'?/) || stream.match(/^"[^"\n]*"?/)) { st.start = false; st.expectOpt = false; return 'string'; }
    if (stream.match(/^\$[^$\n]*\$/)) { st.start = false; return 'special'; }
    if (stream.match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/)) { st.start = false; st.expectOpt = false; return 'number'; }
    if (stream.match(/^[A-Za-z_]\w*/)) {
      const w = stream.current(), start = st.start; st.start = false;
      if (st.opt === 1 && st.expectOpt) { st.expectOpt = false; return 'propertyName'; }
      st.expectOpt = false;
      if (start && STMT_WORDS.has(w)) { st.holder = OPT_HOLDERS.has(w); return 'keyword'; }
      if (PRIORS.includes(w)) return 'atom';
      if (FUNCTIONS[w] && /^\s*\(/.test(stream.string.slice(stream.pos))) return 'function';
      st.holder = false;
      return 'variableName';
    }
    const c = stream.next();
    if (c === ';') { st.start = true; st.opt = 0; st.holder = false; st.expectOpt = false; return 'punctuation'; }
    if (c === '(') { if (st.opt) st.opt++; else if (st.holder) { st.opt = 1; st.expectOpt = true; } st.holder = false; return 'bracket'; }
    if (c === ')') { if (st.opt) st.opt--; return 'bracket'; }
    if (c === ',' && st.opt === 1) { st.expectOpt = true; return 'punctuation'; }
    if (c === '[' || c === ']') return 'bracket';
    if (c === '#') { st.start = false; return 'meta'; }
    st.start = false;
    return 'operator';
  },
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } }, closeBrackets: { brackets: ['(', '[', "'", '"'] } },
};
const modLang = StreamLanguage.define(modMode);
const style = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--dy-kw)', fontWeight: '600' }, { tag: t.comment, color: 'var(--dp-comment)', fontStyle: 'var(--dp-comment-style)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--syn-arg)' }, { tag: t.number, color: 'var(--syn-math)' },
  { tag: t.meta, color: '#a0527a', fontWeight: '500' }, { tag: t.propertyName, color: 'var(--dy-opt)' }, { tag: t.atom, color: 'var(--dy-opt)', fontStyle: 'italic' },
  { tag: t.function(t.variableName), color: 'var(--ink)', fontWeight: '500' }, { tag: [t.bracket, t.operator, t.punctuation], color: 'var(--syn-brace)' },
]);
const theme = EditorView.theme({
  '&.cm-focused': { outline: 'none' },
  '&': { height: '100%', fontSize: 'var(--dp-size, 14px)', color: 'var(--ink)', backgroundColor: 'var(--paper)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' },
  '.cm-content': { padding: '10px 0', caretColor: 'var(--accent)' },
  '.cm-gutters': { backgroundColor: 'var(--paper)', color: 'var(--faint)', border: 'none', borderRight: '1px solid var(--line)' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' }, '.cm-activeLineGutter': { backgroundColor: 'var(--active-line)', color: 'var(--ink)' },
  // the selection is drawn above the text and blended (as in StochaTeX's editor): below it, the block backgrounds and the
  // rows of the column view would hide it
  '.cm-selectionLayer': { zIndex: '3 !important', mixBlendMode: 'var(--sel-blend, multiply)', pointerEvents: 'none' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionLayer .cm-selectionBackground': { backgroundColor: 'var(--sel) !important', borderRadius: '2px' },
  '.cm-content ::selection': { backgroundColor: 'transparent' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-tooltip': { backgroundColor: 'var(--panel)', color: 'var(--ink)', border: '1px solid var(--line)', borderRadius: '8px', boxShadow: '0 6px 24px rgba(0,0,0,.18)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' },
  '.cm-tooltip-autocomplete ul li[aria-selected] .cm-completionDetail': { color: 'var(--accent-ink)' },
  '.cm-panels': { backgroundColor: 'var(--panel)', color: 'var(--ink)', borderColor: 'var(--line)' },
  '.cm-matchingBracket': { backgroundColor: 'var(--accent-soft)', outline: 'none' },
  '.cm-flash': { backgroundColor: 'var(--flash)' },
});

// declared names by type, and the leads and lags, from the last check (a decoration field)
const setSyms = StateEffect.define();
const symField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) { for (const e of tr.effects) if (e.is(setSyms)) return e.value; return tr.docChanged ? deco.map(tr.changes) : deco; },
  provide: (f) => EditorView.decorations.from(f),
});
const MARK = { endo: Decoration.mark({ class: 'cm-dy-endo' }), exo: Decoration.mark({ class: 'cm-dy-exo' }), exo_det: Decoration.mark({ class: 'cm-dy-exo' }), param: Decoration.mark({ class: 'cm-dy-param' }), local: Decoration.mark({ class: 'cm-dy-local' }), trend: Decoration.mark({ class: 'cm-dy-endo' }) };
const LEAD = Decoration.mark({ class: 'cm-dy-lag lead' }), LAG = Decoration.mark({ class: 'cm-dy-lag lag' });
// descriptions read from comments ("C // consumption 1"): the // and a typed number fade, the description reads
// as a label, and a small tag gives the notepad's own count ("variable 1"); equations get "eq. 3"
const FAINT = Decoration.mark({ class: 'cm-dy-faint' }), DESC = Decoration.mark({ class: 'cm-dy-desc' });
class Tag extends WidgetType {
  constructor(text, bad, title) { super(); this.text = text; this.bad = bad; this.title = title; }
  eq(o) { return o.text === this.text && o.bad === this.bad && o.title === this.title; }
  toDOM() { return h('span', { class: 'cm-dy-tag' + (this.bad ? ' bad' : ''), title: this.title || '' }, this.text); }
  ignoreEvent() { return false; }
}
function symbolDecorations(text, result) {
  const ranges = [];
  for (const tk of tokenize(text)) if (tk.t === 'id') { const s = result.symbols.get(tk.v); if (s && MARK[s.type]) ranges.push(MARK[s.type].range(tk.from, tk.to)); }
  for (const l of result.lags) if (l.to <= text.length) ranges.push((l.lag > 0 ? LEAD : LAG).range(l.from, l.to));
  const rowAt = (pos) => viewMode() === 'columns' && (result.rows || []).some(r => pos >= r.from && pos <= r.to);
  if (prefs.get('labels', true) && viewMode() !== 'plain') {
    for (const l of result.labels || []) {
      if (rowAt(l.at)) continue;
      const c = l.comment;
      if (c) {
        if (c.markTo > c.from) ranges.push(FAINT.range(c.from, c.markTo));
        if (c.desc && c.descTo > c.descFrom) ranges.push(DESC.range(c.descFrom, c.descTo));
        if (c.numFrom >= 0) ranges.push(FAINT.range(c.numFrom, c.numTo));
      }
      ranges.push(Decoration.widget({ widget: new Tag(l.text, l.bad, l.bad ? `Your comment says ${c.num}; in the order of the declarations ${l.name} is ${l.text}` : `${l.name} is ${l.text} in the order of the declarations`), side: 1 }).range(l.at));
    }
    for (const e of result.equations || []) if (!rowAt(e.lineEnd)) ranges.push(Decoration.widget({ widget: new Tag(`eq. ${e.n}${e.last > e.n ? '–' + e.last : ''}`, false, `Equation ${e.n}${e.last > e.n ? '–' + e.last + ' (an @#for loop)' : ''} of the model, as Dynare numbers it${e.desc ? ': ' + e.desc : ''}`), side: 1 }).range(e.lineEnd));
  }
  return Decoration.set(ranges.filter(r => r.from <= text.length && r.to <= text.length), true);
}

// ---- the file as blocks (cards) ----------------------------------------------------------------------------------
const setCards = StateEffect.define();
const cardField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) { for (const e of tr.effects) if (e.is(setCards)) return e.value; return tr.docChanged ? deco.map(tr.changes) : deco; },
  provide: (f) => EditorView.decorations.from(f),
});
const kindClass = (sec) => sec.kind !== 'block' ? sec.kind : sec.name === 'model' || sec.name === 'model_replace' ? 'model' : /shocks|shock_paths/.test(sec.name) ? 'shocks' : /^estimated_params/.test(sec.name) ? 'estim' : /^(initval|endval|histval|steady_state_model)$/.test(sec.name) ? 'values' : 'other';
// the card's title (the comment line just above the block): edited here, written back into that comment; a card
// without one offers "add a title", which adds a // comment line above the block
function cardTitle(view, sec) {
  const el = h('span', { class: 'tt ed' + (sec.title ? '' : ' none'), title: sec.title ? 'Click to edit this title (the comment above the block)' : 'Add a title (a // comment above the block)', 'data-empty': 'add a title' }, sec.title || '');
  el.addEventListener('mousedown', (e) => {
    e.preventDefault(); e.stopPropagation(); if (el.classList.contains('editing')) return;
    if (sec.titleRange) return editCell(view, el, sec.title, { range: sec.titleRange });
    editCell(view, el, '', { insertLine: sec.from });
  });
  return el;
}
class CardHead extends WidgetType {
  constructor(sec, folded) { super(); this.sec = sec; this.folded = folded; this.key = JSON.stringify([sec.label, sec.title, sec.summary, sec.ok, sec.errors, sec.warnings, folded]); }
  eq(o) { return o.key === this.key; }
  toDOM(view) {
    const sec = this.sec;
    const fold = h('button', { class: 'dp-fold', title: this.folded ? 'Show this block' : 'Fold this block', 'aria-label': this.folded ? 'Show' : 'Fold', onMousedown: (e) => { e.preventDefault(); toggleFold(view, this.sec); } }, this.folded ? '▸' : '▾');
    return h('div', { class: 'dp-card-head k-' + kindClass(sec) }, h('div', { class: 'in' }, fold,
      h('span', { class: 'lb' + (sec.kind === 'block' ? ' mono' : '') }, sec.label), cardTitle(view, sec),
      h('span', { class: 'sp' }),
      sec.errors ? h('span', { class: 'bd err' }, `${sec.errors} error${sec.errors > 1 ? 's' : ''}`) : null, sec.warnings ? h('span', { class: 'bd warn' }, `${sec.warnings} slip${sec.warnings > 1 ? 's' : ''}`) : null,
      sec.summary ? h('span', { class: 'sm' + (sec.ok === true ? ' ok' : sec.ok === false ? ' no' : '') }, (sec.ok === true ? '✓ ' : sec.ok === false ? '✗ ' : '') + sec.summary) : null));
  }
  ignoreEvent() { return true; }
  get estimatedHeight() { return 34; }
}
function foldRange(state, sec) { const first = state.doc.lineAt(Math.min(sec.from, state.doc.length)); const to = Math.min(sec.to, state.doc.length); return first.to < to ? { from: first.to, to } : null; }
function isFolded(state, sec) { const r = foldRange(state, sec); if (!r) return false; let f = false; foldedRanges(state).between(r.from, r.to, (a, b) => { if (a === r.from && b === r.to) f = true; }); return f; }
function toggleFold(view, sec) {
  const r = foldRange(view.state, sec); if (!r) return;
  view.dispatch({ effects: isFolded(view.state, sec) ? unfoldEffect.of(r) : foldEffect.of(r) });
  setTimeout(() => cur?.result && drawCardsNow(), 0);
}
function cardDecorations(state, result) {
  if (viewMode() === 'plain' || !result?.sections?.length) return Decoration.none;
  const doc = state.doc, ranges = [];
  for (const sec of result.sections) {
    if (sec.from > doc.length) continue;
    const k = 'k-' + kindClass(sec), a = doc.lineAt(sec.from).number, b = doc.lineAt(Math.min(sec.to, doc.length)).number;
    ranges.push(Decoration.widget({ widget: new CardHead(sec, isFolded(state, sec)), block: true, side: -1 }).range(doc.line(a).from));
    for (let i = a; i <= b; i++) ranges.push(Decoration.line({ class: `dp-card ${k}${i === b ? ' dp-card-last' : ''}` }).range(doc.line(i).from));
  }
  return Decoration.set(ranges, true);
}
function drawCardsNow() { if (!cur?.result) return; view.dispatch({ effects: setCards.of(cardDecorations(view.state, cur.result)) }); stickyHead(); }
// the header of the block at the top of the window stays in sight while a long block scrolls
function stickyHead() {
  const el = $('sticky'); const r = cur?.result;
  if (!el || !r || viewMode() === 'plain') { if (el) el.hidden = true; return; }
  const top = view.scrollDOM.scrollTop + 2, blk = view.lineBlockAtHeight(top), pos = blk.from;
  const sec = r.sections.find(x => pos > x.from && pos <= x.to && view.state.doc.lineAt(Math.min(x.from, view.state.doc.length)).from < pos);
  if (!sec || view.lineBlockAt(Math.min(sec.to, view.state.doc.length)).bottom - top < 40) { el.hidden = true; return; }
  const w = new CardHead(sec, false).toDOM(view);
  el.replaceChildren(w); el.hidden = false;
  el.style.left = (view.contentDOM.getBoundingClientRect().left - $('editor').getBoundingClientRect().left) + 'px';
  el.onclick = () => { view.dispatch({ effects: EditorView.scrollIntoView(sec.from, { y: 'start', yMargin: 4 }) }); };
}

// ---- columns: lines shown as neat rows (# · name · description …); the statement under the cursor shows its text --------
const setRows = StateEffect.define();
// while the mouse button is held (a click or a drag), rows do not switch between row and text: the layout would
// move under the mouse and the selection would start on the wrong line. They switch when the button is let go.
let dragFreeze = false;
const TABLE = { decl: 'decl', calib: 'calib', eq: 'eq', note: 'eq', shock: 'shock', assign: 'assign', estim: 'estim' };
const headTable = (b) => BLOCKS[b]?.kind === 'model' ? 'eq' : BLOCKS[b]?.kind === 'shocks' ? 'shock' : BLOCKS[b]?.kind === 'assign' ? 'assign' : BLOCKS[b]?.kind === 'estim' ? 'estim' : null;
const PLURAL = { endo: 'Variables', exo: 'Shocks', exo_det: 'Deterministic shocks', param: 'Parameters', trend: 'Trends', local: '# locals' };
function codeSpans(text, syms) {
  // the equation, coloured like the code: names by type, leads and lags small
  const out = []; let at = 0; const toks = tokenize(text);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]; if (t.t === 'nl') continue;
    if (t.from > at) out.push(document.createTextNode(text.slice(at, t.from)));
    if (t.t === 'id') {
      const sy = syms.get(t.v);
      out.push(h('span', { class: sy ? 'cm-dy-' + (sy.type === 'exo_det' ? 'exo' : sy.type === 'trend' ? 'endo' : sy.type) : '' }, t.v));
      const a = toks[i + 1], b = toks[i + 2], c = toks[i + 3], d = toks[i + 4];
      if (a?.v === '(' && ((b && /^[+-]$/.test(b.v) && c?.t === 'num' && d?.v === ')') || (b?.t === 'num' && c?.v === ')'))) {
        const end = (b.t === 'num' ? c : d).to, lagTxt = text.slice(a.from, end), neg = /-/.test(lagTxt);
        out.push(h('span', { class: 'cm-dy-lag ' + (neg ? 'lag' : 'lead') }, lagTxt)); i += b.t === 'num' ? 2 : 3; at = end; continue;
      }
    } else if (t.t === 'num') out.push(h('span', { class: 'r-num' }, text.slice(t.from, t.to)));
    else if (t.t === 'op') out.push(h('span', { class: 'r-op' }, text.slice(t.from, t.to)));
    else out.push(document.createTextNode(text.slice(t.from, t.to)));
    at = t.to;
  }
  if (at < text.length) out.push(document.createTextNode(text.slice(at)));
  return out;
}
// a description, edited where it is shown: written back where it lives in the file (the comment on the declaration,
// the long_name, the equation's tag or comment), or added (a // comment, or long_name on a line with several names)
function descChange(view, target, text) {
  const doc = view.state.doc, src = doc.toString(), r = cur?.result; if (!r) return null;
  const clean = text.replace(/\s+/g, ' ').trim();
  const rep = (from, to, insert) => ({ from, to, insert });
  if (target.insertLine != null) { if (!clean) return null; const ln = doc.lineAt(target.insertLine); const ind = /^\s*/.exec(ln.text)[0]; return rep(ln.from, ln.from, `${ind}// ${clean}\n`); }
  if (target.range) { if (src.slice(target.range.from, target.range.to) !== target.range.was) return null; const sp = !target.range.was && src[target.range.from - 1] === ':' ? ' ' : ''; return rep(target.range.from, target.range.to, sp + clean); }
  if (target.eq) {
    const e = target.eq;
    if (e.descRange) { if (src.slice(e.descRange.from, e.descRange.to) !== (e.descFrom === 'tag' ? e.desc : src.slice(e.descRange.from, e.descRange.to))) return null; return rep(e.descRange.from, e.descRange.to, e.descFrom === 'tag' ? clean.replace(/'/g, "''") : clean); }
    if (e.addAt != null && clean) return rep(e.addAt, e.addAt, '  // ' + clean);
    return null;
  }
  if (target.comment) { const c = target.comment; if (src.slice(c.descFrom, c.descTo) !== (c.desc || '')) return null; return rep(c.descFrom, c.descTo, clean + (c.num != null && c.descTo === c.numFrom && clean ? ' ' : '')); }
  const sy = r.symbols.get(target.sym); if (!sy || !sy.decl) return null;
  const c = sy.comment;
  if (c) { if (src.slice(c.descFrom, c.descTo) !== (c.desc || '')) return null; return rep(c.descFrom, c.descTo, clean + (c.num != null && c.descTo === c.numFrom && clean ? ' ' : '')); }
  if (sy.longName != null) {
    const m = /^\s*\(\s*long_name\s*=\s*'((?:[^']|'')*)'/.exec(src.slice(sy.decl.to, sy.decl.to + 400));
    if (m) { const at = sy.decl.to + m[0].length - 1 - m[1].length; return rep(at, at + m[1].length, clean.replace(/'/g, "''")); }
  }
  if (!clean) return null;
  if (sy.alone && sy.lineEnd != null) return rep(sy.lineEnd, sy.lineEnd, '  // ' + clean);
  return rep(sy.decl.to, sy.decl.to, ` (long_name='${clean.replace(/'/g, "''")}')`);
}
function editCell(view, el, current, target) {
  const input = h('input', { class: 'dp-desc-in', type: 'text', value: current || '', placeholder: 'Description', 'aria-label': 'Description' });
  el.replaceChildren(input); el.classList.add('editing');
  let done = false;
  const finish = (save) => {
    if (done) return; done = true;
    if (save && input.value.trim() !== (current || '').trim()) {
      const ch = descChange(view, target, input.value);
      if (ch) { view.dispatch({ changes: ch, userEvent: 'input.description' }); toast(target.range || target.insertLine != null ? 'Saved in the file. Ctrl+Z undoes it.' : 'Description saved in the file. Ctrl+Z undoes it.'); }
      else toast('Could not write this description here: edit it in the text.', 'err');
    } else { el.classList.remove('editing'); el.replaceChildren(current || ''); }
    view.focus();
  };
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
  input.addEventListener('blur', () => finish(true));
  setTimeout(() => { input.focus(); input.select(); }, 0);
}
class RowWidget extends WidgetType {
  constructor(row, header, diag, result, text) { super(); this.row = row; this.header = header; this.diag = diag; this.result = result; this.text = text; this.key = JSON.stringify([row, header, diag && [diag.severity, diag.title], text]); }
  eq(o) { return o.key === this.key; }
  toDOM(view) {
    const r = this.row, syms = this.result.symbols, tbl = r.type === 'head' ? headTable(r.block) : TABLE[r.type];
    // press on a row: the cursor goes to that place; drag: select from there (the layout stays still until the button is let go)
    const go = (pos) => (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); dragFreeze = true;
      const anchor = Math.min(pos, view.state.doc.length);
      view.dispatch({ selection: e.shiftKey ? { anchor: view.state.selection.main.anchor, head: anchor } : { anchor } }); view.focus();
      const move = (ev) => {
        const a = e.shiftKey ? view.state.selection.main.anchor : anchor;
        let head = view.posAtCoords({ x: ev.clientX, y: ev.clientY }, false); if (head == null) return;
        // over a row, take its whole line (to its end when dragging down, from its start when dragging up)
        const rowEl = ev.target?.closest?.('.dp-row');
        if (rowEl) { try { const ln = view.state.doc.lineAt(view.posAtDOM(rowEl)); head = head >= a ? ln.to : ln.from; } catch {} }
        view.dispatch({ selection: { anchor: a, head } });
      };
      const up = () => { removeEventListener('mousemove', move, true); removeEventListener('mouseup', up, true); };
      addEventListener('mousemove', move, true); addEventListener('mouseup', up, true);
    };
    const cell = (cls, content, pos, title) => h('span', { class: 'c ' + cls, title: title || '', 'data-pos': String(pos ?? r.from) }, content);
    // the description: same place in every table (right after #), and editable
    const dcell = (text, target) => {
      const el = h('span', { class: 'c ds ed' + (text ? '' : ' none'), title: 'Click to edit the description', 'data-empty': text ? null : 'add a description' }, text || '');
      el.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); if (!el.classList.contains('editing')) editCell(view, el, text, target); });
      return el;
    };
    const num = (n, bad, title) => cell('n' + (bad ? ' bad' : ''), n == null ? '' : String(n), r.from, title);
    const box = h('span', { class: 'dp-row t-' + (tbl || 'x') + (r.type === 'note' ? ' note' : '') });
    // every press on the row is handled here, the gaps between the columns too: the place is the cell's, else the
    // row's first cell's, else the line's start (left to the editor, a press in a gap went to the next line)
    box.addEventListener('mousedown', (e) => {
      if (e.target.closest('.ds.ed, .dp-desc-in')) return;
      const c = e.target.closest('[data-pos]') || e.target.closest('.rw')?.querySelector('[data-pos]');
      go(c ? +c.dataset.pos : r.from)(e);
    });
    const headRow = (...cols) => box.append(h('span', { class: 'hd' }, ...cols.map(c => h('span', { class: 'c' }, c))));
    const tcls = (t) => 'cm-dy-' + (t === 'exo_det' ? 'exo' : t === 'trend' ? 'endo' : t);
    const symDesc = (n) => syms.get(n)?.desc || '';
    if (r.type === 'decl') {
      const kind = r.kind;
      if (this.header) headRow('#', 'Description', `${PLURAL[kind] || r.kw} · ${[...syms.values()].filter(v => v.type === kind).length}`, 'Equations');
      for (const n of r.items) {
        const sy = syms.get(n) || {}, c = sy.comment, bad = c && c.num != null && c.num !== sy.number;
        box.append(h('span', { class: 'rw' }, num(sy.number, bad, bad ? `Your comment says ${c.num}; in the order of the declarations ${n} is ${sy.number}` : ''),
          dcell(sy.desc || '', { sym: n }), cell('nm ' + tcls(sy.type), n, sy.decl?.from),
          cell('ct', sy.type === 'param' || sy.type === 'local' ? (sy.eqs ? String(sy.eqs) : '–') : String(sy.eqs ?? 0), sy.decl?.from, 'In how many model equations')));
      }
      if (!r.items.length && !this.header) box.classList.add('empty');
      return box;
    }
    if (r.type === 'calib') {
      if (this.header) headRow('#', 'Description', 'Parameter', 'Value');
      for (const it of r.items) {
        const sy = syms.get(it.name) || {}, own = sy.desc, lineDesc = r.items.length === 1 && r.comment?.desc;
        box.append(h('span', { class: 'rw' }, num(sy.number), dcell(own || lineDesc || '', own || !lineDesc ? { sym: it.name } : { comment: r.comment }), cell('nm cm-dy-param', it.name, r.from), cell('vl', codeSpans(it.value, syms), it.valueFrom)));
      }
      return box;
    }
    if (r.type === 'head') {
      const t = headTable(r.block);
      if (t === 'eq') headRow('#', 'Description', 'Equation');
      else if (t === 'shock') headRow('#', 'Description', 'Shock', 'Std. error');
      else if (t === 'assign') headRow('#', 'Description', 'Variable', r.block === 'steady_state_model' ? 'Steady state' : 'Value');
      else if (t === 'estim') headRow('#', 'Description', 'Parameter', 'Prior', 'Mean', 'Std. dev.', 'Start', 'Bounds');
      return box;
    }
    if (r.type === 'note') { box.append(h('span', { class: 'rw' }, cell('n', ''), cell('nt', r.text, r.comment?.from))); return box; }
    if (r.type === 'eq') {
      const label = r.local != null ? (r.first ? '#' : '') : (r.first && r.n != null ? (r.last > r.n ? `${r.n}–${r.last}` : String(r.n)) : '');
      const e = (this.result.equations || []).find(x => x.from === r.eqFrom);
      const d = r.local != null ? cell('nm cm-dy-local', r.first ? `# ${r.local}` : '', r.from) : r.first && e ? dcell(r.name || '', { eq: e }) : cell('ds', '', r.from);
      box.append(h('span', { class: 'rw' }, num(label || null), d, cell('eqt', codeSpans(this.text.slice(r.codeFrom - r.from, r.codeTo - r.from).replace(/\s*;\s*$/, ''), syms), r.codeFrom)));
      return box;
    }
    if (r.type === 'shock') {
      for (const it of r.items) { const n0 = it.names[0], sy = syms.get(n0) || {}; box.append(h('span', { class: 'rw' }, num(it.corr ? null : sy.number), it.corr ? cell('ds', '', r.from) : dcell(symDesc(n0), { sym: n0 }), cell('nm cm-dy-exo', it.corr ? `corr ${it.names.join(', ')}` : n0, r.from), cell('vl', it.std ? codeSpans(it.std, syms) : it.variance ? ['variance ', ...codeSpans(it.variance, syms)] : '', r.from))); }
      return box;
    }
    if (r.type === 'assign') {
      for (const it of r.items) { const sy = syms.get(it.sym); box.append(h('span', { class: 'rw' }, num(sy?.number), sy ? dcell(sy.desc || '', { sym: it.sym }) : cell('ds', 'helper', r.from, 'A name that is not declared: a helper of steady_state_model'), cell('nm' + (sy ? ' ' + tcls(sy.type) : ''), it.name, r.from), cell('vl', codeSpans(it.value, syms), r.from))); }
      return box;
    }
    if (r.type === 'estim') {
      const nm = r.name.replace(/^(stderr|corr)\s+/, ''), sy = syms.get(nm);
      box.append(h('span', { class: 'rw' }, num(sy?.number), sy ? dcell(sy.desc || '', { sym: nm }) : cell('ds', '', r.from), cell('nm ' + tcls(sy?.type || 'param'), r.name, r.from), cell('pr', r.prior || '', r.from), cell('vl', r.mean || '', r.from), cell('vl', r.std || '', r.from), cell('vl', r.start || '', r.from), cell('vl', r.bounds || '', r.from)));
      return box;
    }
    return box;
  }
  ignoreEvent(e) { return e.type === 'mousedown' || !!(e.target && e.target.closest && e.target.closest('.ds.ed, .dp-desc-in')); }
}
// the title section at the top of the file, shown as a title card: title and status, a byline (author · university ·
// date · Dynare), the description (two lines, then "Show all"), other fields, live facts about the model, the command
// to run it with Copy, "Add a field" and when it was saved. What is written lives in the comment block and is edited
// on the card; the facts and the status are worked out from the file.
const BYLINE = [/^(authors?|names?|by)$/i, /^(university|universities|institution|affiliation|department|faculty|school)$/i, /^(date|created|updated|last updated)$/i, /^dynare$/i];
const FIELD_CHOICES = ['Author', 'University', 'Supervisor', 'Date', 'Dynare', 'Email', 'Version', 'Notes', 'Calibration', 'Data'];
const openDesc = new Set();       // title cards showing every description line (by tab)
const hhmm = (t) => { const d = new Date(t); return d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0'); };
function titleInfo(result) {
  const tab = cur, ds = result.diagnostics || [];
  const dirty = tab ? view.state.doc.toString() !== tab.saved : false;
  const where = !tab ? '' : tab.kind === 'folder' ? `in ${folder.dir?.name || 'the folder'}` : tab.kind === 'project' ? 'in the StochaTeX project' : tab.kind === 'file' ? 'to the file' : '';
  return {
    file: tab?.name || 'model.mod', open: tab ? openDesc.has(tab.key) : false,
    saved: !tab ? '' : dirty ? 'Not saved' : tab.kind === 'new' ? 'Not saved yet' : `Saved${tab.savedAt ? ' at ' + hhmm(tab.savedAt) : ''} ${where}`.trim(),
    errors: ds.filter(d => d.severity === 'error').length, slips: ds.filter(d => d.severity === 'warning').length,
    first: (ds.find(d => d.severity === 'error') || ds.find(d => d.severity === 'warning'))?.from ?? null,
    stats: result.stats, commands: (result.commands || []).map(c => c.text),
  };
}
class TitleCard extends WidgetType {
  constructor(hd, info) { super(); this.hd = hd; this.info = info; this.key = JSON.stringify([hd, info]); }
  eq(o) { return o.key === this.key; }
  toDOM(view) {
    const hd = this.hd, info = this.info, st = info.stats || {};
    const ed = (tag, cls, text, from, placeholder, key) => {
      const el = h(tag, { class: cls + ' ed' + (text ? '' : ' none'), title: 'Click to edit', 'data-empty': placeholder, 'data-key': key || null }, text || '');
      el.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); if (!el.classList.contains('editing')) editCell(view, el, text, { range: { from, to: from + (text || '').length, was: text || '' } }); });
      return el;
    };
    const stop = (fn) => (e) => { e.preventDefault(); e.stopPropagation(); fn(e); };
    // byline: the first author, university, date and Dynare fields, in that order; the other fields below
    const by = [], used = new Set();
    for (const re of BYLINE) { const f = hd.fields.find(x => re.test(x.key) && !used.has(x)); if (f) { used.add(f); by.push(f); } }
    const sup = hd.fields.filter(f => /^(supervisors?|co-?supervisors?|second supervisor|supervised by|advisors?|co-?advisors?)$/i.test(f.key)); sup.forEach(f => used.add(f));
    const others = hd.fields.filter(f => !used.has(f));
    // the author's name and the university in bold
    const strong = (f) => BYLINE[0].test(f.key) || BYLINE[1].test(f.key);
    const byline = by.length ? h('div', { class: 'by' }, ...by.flatMap((f, i) => [i ? h('span', { class: 'dot' }, '·') : null, /^dynare$/i.test(f.key) ? h('span', {}, 'Dynare ') : null, ed('span', 'bv' + (strong(f) ? ' strong' : ''), f.value, f.from, f.key.toLowerCase(), f.key)])) : null;
    // supervisors: a line of their own, names in bold
    const supLine = sup.length ? h('div', { class: 'sup' }, h('span', { class: 'k' }, sup.length > 1 || /,| and /.test(sup[0].value) ? 'Supervisors' : 'Supervisor'),
      ...sup.flatMap((f, i) => [i ? h('span', { class: 'dot' }, '·') : null, ed('span', 'bv strong', f.value, f.from, 'name', f.key)])) : null;
    // status: errors, slips, or ready
    const status = info.errors ? ['err', `${info.errors} error${info.errors > 1 ? 's' : ''}`] : info.slips ? ['warn', `${info.slips} slip${info.slips > 1 ? 's' : ''}`] : ['ok', '✓ Ready to run'];
    const chip = h('button', { class: 'st ' + status[0], title: info.first != null ? 'Go to the first problem' : 'StochaTeX’s checks found nothing; Dynare has the final word',
      onMousedown: stop(() => { if (info.first != null) { view.dispatch({ selection: { anchor: info.first }, scrollIntoView: true }); view.focus(); } }) }, status[1]);
    // the description: two lines, then "Show all"
    const desc = hd.desc.length ? h('div', { class: 'dsc' }, ...hd.desc.map(d => ed('div', 'dl', d.text, d.from, ''))) : null;
    // facts worked out from the file
    const tile = (n, l, cls = '', title = '') => h('div', { class: 'tile ' + cls, title }, h('div', { class: 'n' }, n), h('div', { class: 'l' }, l));
    const balanced = st.equations === st.endogenous;
    const facts = h('div', { class: 'facts' },
      tile(`${st.equations} ${balanced ? '=' : '≠'} ${st.endogenous}`, balanced ? 'equations = variables' : 'equations ≠ variables', balanced ? 'ok' : 'err', 'Model equations against variables declared with var'),
      tile(String(st.shocks), st.shocks === 1 ? 'shock' : 'shocks'),
      tile(String(st.parameters), !st.parameters ? 'parameters' : st.missingValues ? `parameters, ${st.missingValues} without a value` : 'parameters, all set', st.missingValues ? 'warn' : ''),
      st.estimated ? tile(String(st.estimated), 'estimated') : null);
    // how to run it
    const base = info.file.replace(/\.mod$/i, ''), cmd = `dynare ${base}`;
    const copy = h('button', { class: 'cp', title: 'Copy the command for MATLAB', onMousedown: stop(() => { navigator.clipboard?.writeText(cmd).then(() => toast(`Copied: ${cmd}`), () => toast(cmd)); }) }, icon('files', 13), 'Copy');
    const run = h('div', { class: 'run' }, h('span', { class: 'lb' }, 'Run'), h('code', {}, cmd), copy,
      h('span', { class: 'rn' }, info.commands.length ? 'runs: ' + info.commands.join(' · ') : 'runs nothing yet: add stoch_simul, steady …'));
    // other fields, "Add a field", saved
    const extra = others.length ? h('div', { class: 'fl' }, ...others.flatMap(f => [h('span', { class: 'k' }, f.key), ed('span', 'v', f.value, f.from, 'add', f.key)])) : null;
    const add = h('button', { class: 'add', onMousedown: stop((e) => addField(view, hd, e.currentTarget)) }, '+ Add a field');
    // the space around the card is padding on a wrapper, not margin: the editor measures a widget without its margins
    return h('div', { class: 'dp-title-wrap' }, h('div', { class: 'dp-title-card' },
      h('div', { class: 'top' }, h('div', { class: 'tw' }, ed('div', 'tt', hd.title, hd.titleFrom, 'Title of the model'), byline, supLine), chip),
      desc, extra, facts, run,
      h('div', { class: 'foot' }, add, h('span', { class: 'sv' }, info.saved), h('span', { class: 'sp' }),
        h('button', { class: 'raw', title: 'Edit the comment lines themselves', onMousedown: stop(() => { view.dispatch({ selection: { anchor: hd.titleFrom ?? hd.from } }); view.focus(); }) }, 'Edit as text'))));
  }
  ignoreEvent() { return true; }
}
function refreshTitle() { if (cur?.result) view.dispatch({ effects: setRows.of({ rows: cur.result.rows, result: cur.result }) }); }
function addField(view, hd, anchor) {
  const have = new Set(hd.fields.map(f => f.key.toLowerCase()));
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], d = new Date();
  const value = { Date: `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`, Dynare: '7.2' };
  const nSup = hd.fields.filter(f => /supervis|advis/i.test(f.key)).length;
  menu(anchor, [{ heading: 'Add a field' }, ...FIELD_CHOICES.filter(k => k === 'Supervisor' || !have.has(k.toLowerCase())).map(k => ({ label: k === 'Supervisor' && nSup ? 'Another supervisor' : k, onClick: () => {
    // a new comment line just above the closing rule (or above the last line, when the rule ends it)
    const doc = view.state.doc, closing = doc.lineAt(Math.min(hd.to, doc.length));
    const at = closing.from;
    view.dispatch({ changes: { from: at, insert: `// ${k}: ${value[k] || ''}\n` }, userEvent: 'input.title' });
    setTimeout(() => { const els = document.querySelectorAll(`.dp-title-card [data-key="${k}"]`), el = els[els.length - 1]; if (el) el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); }, 700);
  } })), ...(FIELD_CHOICES.every(k => have.has(k.toLowerCase())) ? [{ label: 'Every field is there', disabled: true, onClick: () => {} }] : [])]);
}
const FAINT_LINE = Decoration.line({ class: 'dp-faint-line' });
function rowDecorations(state, rows, result) {
  if (viewMode() === 'plain' || !result) return Decoration.none;
  const doc = state.doc, sel = state.selection.ranges, text = doc.toString(), out = [];
  const hd = result.header;
  if (hd && hd.to <= doc.length && !sel.some(x => x.head >= hd.from && x.head <= hd.to || x.anchor >= hd.from && x.anchor <= hd.to)) out.push(Decoration.replace({ widget: new TitleCard(hd, titleInfo(result)), block: true }).range(hd.from, hd.to));
  if (viewMode() !== 'columns' || !rows?.length) return Decoration.set(out, true);
  const raw = (r) => sel.some(x => (x.head >= r.stmtFrom && x.head <= r.stmtTo) || (x.anchor >= r.stmtFrom && x.anchor <= r.stmtTo) || (x.from < r.stmtFrom && x.to > r.stmtTo));
  let prevTable = null, prevTo = -2;
  for (const r of rows) {
    if (r.to > doc.length || r.from > r.to) continue;
    const tbl = r.type === 'head' ? headTable(r.block) : r.type === 'faint' ? prevTable : TABLE[r.type];
    const gap = /\S/.test(text.slice(prevTo + 1, r.from)) && !/^\s*$/.test(text.slice(prevTo + 1, r.from));
    const header = r.type === 'head' ? true : r.type === 'decl' ? !!r.kw : r.type === 'calib' ? (prevTable !== 'calib' || gap) : false;
    prevTable = tbl; prevTo = r.to;
    if (raw(r)) continue;
    if (r.type === 'faint') { if (r.title || r.named) { if (r.to > r.from) out.push(Decoration.replace({ block: true }).range(r.from, r.to)); } else out.push(FAINT_LINE.range(r.from)); continue; }
    if (r.to === r.from) continue;
    // a line with an error or a slip stays as text, so its underline and fixes are in sight
    if ((result.diagnostics || []).some(x => x.severity !== 'info' && x.from <= r.stmtTo && x.to >= r.stmtFrom)) continue;
    out.push(Decoration.replace({ widget: new RowWidget(r, header, null, result, text.slice(r.from, r.to)) }).range(r.from, r.to));
  }
  return Decoration.set(out, true);
}
const rowField = StateField.define({
  create: () => ({ rows: [], result: null, deco: Decoration.none }),
  update(v, tr) {
    let { rows, result } = v, changed = false;
    for (const e of tr.effects) if (e.is(setRows)) { rows = e.value.rows || []; result = e.value.result; changed = true; }
    if (tr.docChanged && !changed && result?.header) { const hd = result.header; result = tr.changes.touchesRange(hd.from, hd.to) ? { ...result, header: null } : { ...result, header: { ...hd, from: tr.changes.mapPos(hd.from), to: tr.changes.mapPos(hd.to, 1), titleFrom: hd.titleFrom != null ? tr.changes.mapPos(hd.titleFrom) : null, desc: hd.desc.map(d => ({ ...d, from: tr.changes.mapPos(d.from) })), fields: hd.fields.map(f => ({ ...f, from: tr.changes.mapPos(f.from) })) } }; }
    if (tr.docChanged && !changed) { rows = rows.filter(r => !tr.changes.touchesRange(r.stmtFrom, r.stmtTo)).map(r => ({ ...r, from: tr.changes.mapPos(r.from), to: tr.changes.mapPos(r.to, 1), stmtFrom: tr.changes.mapPos(r.stmtFrom), stmtTo: tr.changes.mapPos(r.stmtTo, 1), codeFrom: r.codeFrom != null ? tr.changes.mapPos(r.codeFrom) : r.codeFrom, codeTo: r.codeTo != null ? tr.changes.mapPos(r.codeTo, 1) : r.codeTo, comment: r.comment ? { ...r.comment, from: tr.changes.mapPos(r.comment.from), to: tr.changes.mapPos(r.comment.to, 1) } : null })); changed = true; }
    if (!changed && !tr.selection) return v;
    if (!changed && dragFreeze) return v;
    return { rows, result, deco: rowDecorations(tr.state, rows, result) };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

// a card with the description, number and use of a declared name, on hover
const nameHover = hoverTooltip((v, pos) => {
  const r = cur?.result; if (!r) return null;
  const l = v.state.doc.lineAt(pos), text = l.text;
  let a = pos - l.from, b = a; while (a > 0 && /\w/.test(text[a - 1])) a--; while (b < text.length && /\w/.test(text[b])) b++;
  const name = text.slice(a, b), sy = r.symbols.get(name); if (!sy || a === b) return null;
  return { pos: l.from + a, end: l.from + b, above: true, create: () => ({ dom: h('div', { class: 'dp-name' },
    h('div', { class: 'n' }, h('b', { class: 'cm-dy-' + (sy.type === 'exo_det' ? 'exo' : sy.type) }, name), sy.desc ? ' — ' + sy.desc : ''),
    h('div', { class: 'm' }, [sy.number ? `${sy.kindWord} ${sy.number} of ${sy.of}` : sy.kindWord, sy.type === 'param' ? null : `in ${sy.eqs} equation${sy.eqs === 1 ? '' : 's'}`, sy.tex ? `LaTeX: ${sy.tex}` : null].filter(Boolean).join(' · '))) }) };
}, { hoverTime: 350 });

// ---- the checks, shown as underlines with hover cards and one-click fixes -------------------------------------
let tabs = [], cur = null;                 // cur: the active tab
let lastResult = null;
// the view: columns (blocks with neat rows), cards (blocks, the text as it is) or plain text
// two views: columns (blocks with neat rows) or plain text; the old "blocks, text as it is" view is now columns
const viewMode = () => { const v = prefs.get('view', null); if (v === 'plain') return 'plain'; if (v) return 'columns'; return prefs.get('cards', true) ? 'columns' : 'plain'; };
const offAll = () => new Set(prefs.get('off', []));
const offFile = (tab) => new Set(prefs.get('off:' + tab.key, []));
function runChecks(view) {
  const tab = cur; if (!tab) return [];
  const text = view.state.doc.toString();
  let r;
  try { r = lintMod(text, { readFile: includeReader(tab), off: new Set([...offAll(), ...offFile(tab)]) }); }
  catch (e) { console.error('Dynare notepad: the check failed', e); return []; }
  lastResult = r; tab.result = r;
  setTimeout(() => { if (cur === tab && view.state.doc.toString() === text) { view.dispatch({ effects: [setSyms.of(symbolDecorations(text, r)), setCards.of(cardDecorations(view.state, r)), setRows.of({ rows: r.rows, result: r })] }); stickyHead(); drawProblems(); drawOutline(); drawCounts(); } }, 0);
  const len = view.state.doc.length;
  return r.diagnostics.map(d => ({
    from: Math.min(d.from, len), to: Math.min(Math.max(d.to, d.from), len), severity: d.severity,
    message: d.title,
    renderMessage: () => h('div', { class: 'dp-diag' }, h('div', { class: 't' }, d.title), h('div', { class: 'w' }, d.message), h('div', { class: 'r' }, `StochaTeX check · ${d.rule} · Dynare has the final word`)),
    actions: [
      ...d.fixes.map(f => ({ name: f.label, apply: (v) => { v.dispatch({ changes: f.changes, userEvent: 'input.fix' }); v.focus(); } })),
      { name: 'Switch off…', markClass: 'dp-quiet', apply: (v, from) => switchOffMenu(d.rule, v, from) },
    ],
  }));
}
function switchOffMenu(rule, view, pos) {
  const c = view.coordsAtPos(pos) || { left: 100, bottom: 100 };
  menu({ x: c.left, y: c.bottom }, [{ heading: `This check: ${rule}` },
    { label: 'Switch it off for this file', onClick: () => { const s = offFile(cur); s.add(rule); prefs.set('off:' + cur.key, [...s]); forceLinting(view); toast('Switched off for this file. ⋯ → Checks switched off brings it back.'); } },
    { label: 'Switch it off for all files', onClick: () => { const s = offAll(); s.add(rule); prefs.set('off', [...s]); forceLinting(view); toast('Switched off for all files. ⋯ → Checks switched off brings it back.'); } }]);
}

// ---- autocomplete -------------------------------------------------------------------------------------------
const BLOCK_SNIPPETS = {
  model: 'model;\n\t${}\nend;', steady_state_model: 'steady_state_model;\n\t${}\nend;', initval: 'initval;\n\t${}\nend;', endval: 'endval;\n\t${}\nend;', histval: 'histval;\n\t${}\nend;',
  shocks: 'shocks;\n\tvar ${e}; stderr ${0.01};\nend;', estimated_params: 'estimated_params;\n\t${name}, ${beta_pdf}, ${0.5}, ${0.2};\nend;', verbatim: 'verbatim;\n\t${}\nend;',
};
const typeWord = { endo: 'variable', exo: 'shock', exo_det: 'deterministic', param: 'parameter', local: '# local', trend: 'trend' };
function completions(ctx) {
  const word = ctx.matchBefore(/[A-Za-z_@#][\w]*/);
  if (!word && !ctx.explicit) return null;
  const from = word ? word.from : ctx.pos, text = ctx.state.doc.toString();
  // @# directives
  if (word && /^@#?/.test(word.text)) return { from, options: [
    snippetCompletion('@#define ${name} = ${value}', { label: '@#define', type: 'keyword', detail: 'macro' }), snippetCompletion('@#include "${file.mod}"', { label: '@#include', type: 'keyword', detail: 'macro' }),
    snippetCompletion('@#for ${i} in ${1:3}\n\t${}\n@#endfor', { label: '@#for', type: 'keyword', detail: 'loop' }), snippetCompletion('@#if ${condition}\n\t${}\n@#endif', { label: '@#if', type: 'keyword', detail: 'condition' }),
    { label: '@#else', type: 'keyword' }, { label: '@#endif', type: 'keyword' }, { label: '@#endfor', type: 'keyword' }] };
  // an option inside command( … )
  const before = text.slice(Math.max(0, from - 3000), from);
  const om = /(?:^|;)\s*([A-Za-z_]\w*)\s*\(((?:[^();]|\([^()]*\))*)$/.exec(before);
  if (om && OPT_HOLDERS.has(om[1]) && /(^|,)\s*$/.test(om[2])) {
    const name = om[1], opts = COMMANDS[name]?.opts || Object.fromEntries((BLOCKS[name]?.opts || DECLS[name]?.opts || []).map(o => [o, `Option of ${name}`]));
    return { from, options: Object.entries(opts).map(([o, desc]) => { const [d, def] = String(desc).split(' · '); return { label: o, type: 'property', detail: def ? 'default ' + def : '', info: d }; }), validFor: /^\w*$/ };
  }
  const c = contextAt(text, from), syms = (cur?.result || lastResult)?.symbols || new Map();
  const symOpts = (filter) => [...syms].filter(([, s]) => !filter || filter(s)).map(([n, s]) => ({ label: n, type: 'dy-' + (s.type === 'exo_det' ? 'exo' : s.type === 'trend' ? 'endo' : s.type), detail: typeWord[s.type] || '', info: [s.longName, s.tex ? `$${s.tex}$` : null].filter(Boolean).join(' · ') || undefined, boost: 2 }));
  const fnOpts = () => Object.entries(FUNCTIONS).filter(([k]) => k === k.toLowerCase() || k === 'SUM').map(([k, d]) => snippetCompletion(`${k}(\${})`, { label: k, type: 'function', detail: 'function', info: d || undefined, boost: -1 }));
  if (!c.block) {
    if (c.atStart) return { from, options: [
      ...Object.entries(BLOCKS).map(([k, b]) => snippetCompletion(BLOCK_SNIPPETS[k] || `${k};\n\t\${}\nend;`, { label: k, type: 'keyword', detail: 'block', info: b.desc, boost: ['model', 'initval', 'shocks', 'steady_state_model', 'estimated_params'].includes(k) ? 3 : 0 })),
      ...Object.entries(DECLS).map(([k, d]) => ({ label: k, type: 'keyword', detail: 'declaration', info: d.desc, apply: k + ' ', boost: ['var', 'varexo', 'parameters'].includes(k) ? 4 : 0 })),
      ...Object.entries(COMMANDS).map(([k, d]) => ({ label: k, type: 'keyword', detail: 'command', info: d.desc, boost: ['stoch_simul', 'steady', 'check', 'estimation', 'varobs'].includes(k) ? 2 : 0 })),
      ...symOpts(s => s.type === 'param'),
    ], validFor: /^\w*$/ };
    return { from, options: [...symOpts(), ...fnOpts()], validFor: /^\w*$/ };
  }
  const kind = BLOCKS[c.block]?.kind;
  const endOpt = { label: 'end', type: 'keyword', detail: `closes ${c.block}`, apply: 'end;', boost: 1 };
  if (kind === 'shocks') {
    if (c.atStart) return { from, options: [...SHOCK_WORDS.map(w => ({ label: w, type: 'keyword', detail: 'shocks', apply: w + ' ' })), endOpt], validFor: /^\w*$/ };
    return { from, options: symOpts(s => s.type === 'exo' || s.type === 'exo_det' || s.type === 'endo'), validFor: /^\w*$/ };
  }
  if (kind === 'estim') {
    const afterComma = /,\s*$/.test(text.slice(Math.max(0, from - 40), from)) && c.stmt.filter(x => x.v === ',').length === 1;
    if (afterComma) return { from, options: PRIORS.map(p => ({ label: p, type: 'atom', detail: 'prior' })), validFor: /^\w*$/ };
    return { from, options: [...(c.atStart ? [{ label: 'stderr', type: 'keyword', apply: 'stderr ' }, { label: 'corr', type: 'keyword', apply: 'corr ' }, endOpt] : []), ...symOpts(s => c.atStart ? s.type === 'param' : true)], validFor: /^\w*$/ };
  }
  return { from, options: [...symOpts(), ...fnOpts(), ...(c.atStart ? [endOpt] : [])], validFor: /^\w*$/ };
}

// ---- indentation: two spaces inside blocks ------------------------------------------------------------------
const indent = indentService.of((ictx, pos) => {
  const line = ictx.state.doc.lineAt(pos), text = ictx.state.doc.toString();
  const c = contextAt(text, line.from);
  if (!c.block) return 0;
  if (/^\s*end\s*;?/.test(line.text) && line.from === pos - (line.text.length - line.text.trimStart().length)) return 0;
  return ictx.unit;
});

// ---- the editor ----------------------------------------------------------------------------------------------
const wrapC = new Compartment(), numC = new Compartment(), sizeC = new Compartment();
const fb = findBar({
  files: () => folder.files.map(f => f.path), read: (p) => folder.cache.get(p) ?? null, activePath: () => cur?.path ?? null,
  onOpenFile: async (p, from, to) => { await openFolderFile(p); view.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true }); view.focus(); },
});
function extensions() {
  return [
    lineNumbersFor(), highlightActiveLineGutter(), highlightSpecialChars(), history(), drawSelection(), rectangularSelection(), indentOnInput(), bracketMatching(), closeBrackets(),
    highlightActiveLine(), highlightSelectionMatches(), fb.extension, lintGutter(), modLang, syntaxHighlighting(style), theme, symField, cardField, rowField, codeFolding({ placeholderDOM: (v, onclick) => h('span', { class: 'cm-foldPlaceholder', title: 'Folded: click to show', onClick: onclick }, '…') }), nameHover, indent, indentUnit.of('  '),
    wrapC.of(prefs.get('wrap', false) ? EditorView.lineWrapping : []),
    autocompletion({ override: [completions], activateOnTyping: true, icons: true }),
    linter(runChecks, { delay: 350 }),
    keymap.of([
      { key: 'Tab', run: acceptCompletion }, ...fb.keys,
      { key: 'Mod-s', run: () => (save(), true), preventDefault: true }, { key: 'Mod-Shift-s', run: () => (saveAs(), true), preventDefault: true },
      { key: 'Mod-o', run: () => (openPicker(), true), preventDefault: true }, { key: 'Alt-n', run: (v) => nextDiagnostic(v) },
      { key: 'F2', run: () => (renameSymbol(), true) }, { key: 'Mod-g', run: () => (goToLine(), true), preventDefault: true },
      { key: 'Mod-/', run: toggleComment }, { key: 'Mod-=', run: () => (fontSize(1), true) }, { key: 'Mod--', run: () => (fontSize(-1), true) },
      { key: 'Alt-w', run: () => (closeTab(cur), true) }, { key: 'Mod-Shift-b', run: () => (toggleCards(), true), preventDefault: true }, { key: 'Mod-Space', run: startCompletion },
      ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...completionKeymap, indentWithTab, { key: 'Shift-Tab', run: indentLess },
    ]),
    EditorView.updateListener.of((u) => { if (u.docChanged) changed(); if (u.selectionSet || u.docChanged) drawCursor(u.state); }),
  ];
}
function lineNumbersFor() { return numC.of(prefs.get('numbers', true) ? lineNumbers() : []); }
const view = new EditorView({ parent: $('editor'), state: EditorState.create({ doc: '', extensions: extensions() }) });
view.dom.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.target.closest?.('.ds.ed, .dp-desc-in, .dp-card-head, .dp-title-card')) dragFreeze = true; }, true);
addEventListener('mouseup', () => { if (!dragFreeze) return; dragFreeze = false; setTimeout(() => { if (cur?.result) view.dispatch({ effects: setRows.of({ rows: view.state.field(rowField).rows, result: view.state.field(rowField).result }) }); }, 0); }, true);
$('editor').append(h('div', { id: 'sticky', class: 'dp-sticky', hidden: true, title: 'Go to the start of this block' }));
let stickyRaf = 0; view.scrollDOM.addEventListener('scroll', () => { cancelAnimationFrame(stickyRaf); stickyRaf = requestAnimationFrame(stickyHead); });
document.documentElement.style.setProperty('--dp-size', prefs.get('size', 14) + 'px');
function fontSize(d) { const s = Math.max(10, Math.min(24, prefs.get('size', 14) + d)); prefs.set('size', s); document.documentElement.style.setProperty('--dp-size', s + 'px'); view.requestMeasure(); }

// ---- files ---------------------------------------------------------------------------------------------------
// folder: the linked MATLAB folder; files: [{ path, handle }]; cache: path -> text (for @#include and All files)
const folder = { dir: null, files: [], cache: new Map(), granted: false };
const SKIP_DIR = /^(\+.*|\.git|\.svn|node_modules|__pycache__|Output|Graphs)$/;
async function listFolder() {
  if (!folder.dir) return;
  const out = [];
  async function walk(dir, prefix, depth) {
    const entries = []; for await (const [name, hd] of dir.entries()) entries.push([name, hd]);
    const mods = new Set(entries.filter(([n, x]) => x.kind === 'file' && /\.mod$/i.test(n)).map(([n]) => n.replace(/\.mod$/i, '')));
    for (const [name, hd] of entries) {
      if (hd.kind === 'directory') { if (depth < 4 && !SKIP_DIR.test(name) && !mods.has(name)) await walk(hd, prefix + name + '/', depth + 1); }
      else if (/\.(mod|inc|dyn)$/i.test(name)) out.push({ path: prefix + name, handle: hd });
      if (out.length > 400) return;
    }
  }
  try { await walk(folder.dir, '', 0); } catch (e) { console.warn(e); }
  out.sort((a, b) => a.path.localeCompare(b.path));
  folder.files = out;
  await Promise.all(out.map(async f => { try { folder.cache.set(f.path, await (await f.handle.getFile()).text()); } catch {} }));
  drawFolder();
}
// @#include "x": from the folder (relative to the file, then the folder root)
function includeReader(tab) {
  if (tab.kind === 'project') return (name) => (bridge.files.get(tab.pid + ':' + name) ?? undefined);
  if (tab.kind !== 'folder' || !folder.granted) return undefined;
  const dir = tab.path.includes('/') ? tab.path.slice(0, tab.path.lastIndexOf('/') + 1) : '';
  return (name) => {
    const n = name.replace(/^\.\//, '');
    for (const p of [dir + n, n]) { const open = tabs.find(x => x.kind === 'folder' && x.path === p); if (open) return open === cur ? view.state.doc.toString() : open.state.doc.toString(); if (folder.cache.has(p)) return folder.cache.get(p); }
    return null;
  };
}
async function permission(dir, ask) {
  if (!dir.queryPermission) return true;   // a handle that needs no permission (the browser's own storage, in tests)
  try { let s = await dir.queryPermission({ mode: 'readwrite' }); if (s !== 'granted' && ask) s = await dir.requestPermission({ mode: 'readwrite' }); return s === 'granted'; } catch { return false; }
}
async function linkFolder(dir) {
  folder.dir = dir; folder.granted = true; await kv.set('folder', dir);
  await listFolder();
  toast(`Linked “${dir.name || 'the folder'}”: Ctrl+S saves straight into it.`);
  if (!tabs.length && folder.files.length) { const first = folder.files.find(f => /\.mod$/i.test(f.path)); if (first) openFolderFile(first.path); }
  else drawWelcome();
}
async function pickFolder() {
  if (!window.showDirectoryPicker) return toast('Linking a folder needs Chrome or Edge on a computer. You can still open a file and save it.', 'err');
  let dir; try { dir = await window.showDirectoryPicker({ id: 'stochatex-matlab', mode: 'readwrite' }); } catch { return; }
  await linkFolder(dir);
}
async function reconnect() {
  if (!folder.dir) return pickFolder();
  folder.granted = await permission(folder.dir, true);
  if (folder.granted) { await listFolder(); for (const tb of tabs) if (tb.kind === 'folder') { if (!tb.handle) { const f = folder.files.find(x => x.path === tb.path); if (f) { tb.handle = f.handle; tb.mtime = 0; } } await refreshTab(tb, true); } if (cur) forceLinting(view); }
  drawFolder();
}
function drawFolder() {
  const chip = $('folderChip');
  if (!folder.dir) { chip.replaceChildren(icon('folder', 14), h('span', { class: 'chip-name' }, 'Link the MATLAB folder')); chip.dataset.state = 'off'; chip.title = 'Choose the folder MATLAB runs your .mod files from. Ctrl+S then saves straight into it (Chrome or Edge).'; return; }
  chip.replaceChildren(h('span', { class: 'chip-state' }), h('span', { class: 'chip-name' }, folder.dir.name));
  chip.dataset.state = folder.granted ? '' : 'off';
  chip.title = folder.granted ? `MATLAB folder: ${folder.dir.name} · ${folder.files.length} .mod/.inc file${folder.files.length === 1 ? '' : 's'}. Click for its files.` : `Click to reconnect “${folder.dir.name}” (the browser asks again after a restart)`;
}
$('folderChip').onclick = () => {
  if (!folder.dir) return pickFolder();
  if (!folder.granted) return reconnect();
  menu($('folderChip'), [
    { heading: folder.dir.name }, ...folder.files.slice(0, 60).map(f => ({ label: f.path, hint: tabs.some(x => x.kind === 'folder' && x.path === f.path) ? 'open' : '', onClick: () => openFolderFile(f.path) })),
    ...(folder.files.length ? [] : [{ label: 'No .mod files yet', disabled: true, onClick: () => {} }]),
    '-', { label: 'New .mod file in this folder…', onClick: () => newFile(true) }, { label: 'Look again for files', onClick: () => listFolder().then(() => toast(`${folder.files.length} files.`)) },
    { label: 'Link another folder…', onClick: pickFolder }, { label: 'Unlink this folder', onClick: async () => { folder.dir = null; folder.files = []; folder.cache.clear(); folder.granted = false; await kv.del('folder'); drawFolder(); } },
  ]);
};

// tabs: { key, kind: folder | file | project | new, name, path, handle, pid, project, state, saved, mtime, result }
// a file opens with the cursor just after its title section, so the title card shows at once
const newState = (doc, sel) => { if (!sel) { const hd = parseHeader(doc); if (hd) { const at = Math.min(doc.length, hd.to + 1); sel = { anchor: at }; } } return EditorState.create({ doc, selection: sel, extensions: extensions() }); };
function addTab(tab, text) {
  tab.state = newState(text); tab.saved = tab.saved ?? text;
  tabs.push(tab); switchTo(tab); persistTabs();
  if (text !== tab.saved || tab.kind === 'new') kv.set('draft:' + tab.key, { text, saved: tab.saved });
  return tab;
}
function switchTo(tab) {
  if (cur && cur !== tab) cur.state = view.state;
  cur = tab; view.setState(tab.state); lastResult = tab.result || null;
  drawTabs(); drawSave(); drawWelcome(); drawCursor(view.state); forceLinting(view); view.focus();
  prefs.set('active', tab.key);
  document.title = `${tab.name} · Dynare notepad`;
}
async function closeTab(tab) {
  if (!tab) return;
  const text = tab === cur ? view.state.doc.toString() : tab.state.doc.toString();
  if (text !== tab.saved && !(await confirmBox('Close without saving?', `${tab.name} has changes that are not saved. Close it anyway?`, 'Close', true))) return;
  const i = tabs.indexOf(tab); tabs.splice(i, 1); await kv.del('draft:' + tab.key);
  if (cur === tab) { cur = null; if (tabs.length) switchTo(tabs[Math.min(i, tabs.length - 1)]); else { view.setState(newState('')); lastResult = null; drawProblems(); drawOutline(); drawCounts(); drawWelcome(); drawSave(); drawTabs(); document.title = 'Dynare notepad · StochaTeX'; } }
  else drawTabs();
  persistTabs();
}
async function openFolderFile(path) {
  const open = tabs.find(x => x.kind === 'folder' && x.path === path); if (open) return switchTo(open);
  const f = folder.files.find(x => x.path === path); if (!f) return toast(`${path} is not in the folder.`, 'err');
  try { const file = await f.handle.getFile(), text = await file.text(); addTab({ key: 'folder:' + path, kind: 'folder', name: path.split('/').pop(), path, handle: f.handle, mtime: file.lastModified, savedAt: file.lastModified, saved: text }, text); folder.cache.set(path, text); }
  catch (e) { toast(`Could not read ${path}: ${e.message}`, 'err'); }
}
async function openPicker() {
  if (window.showOpenFilePicker) {
    let hs; try { hs = await window.showOpenFilePicker({ id: 'stochatex-mod', types: [{ description: 'Dynare files', accept: { 'text/plain': ['.mod', '.inc', '.dyn'] } }], multiple: true }); } catch { return; }
    for (const hd of hs) {
      // a file inside the linked folder opens as that folder's file
      if (folder.dir && folder.granted) { try { const parts = await folder.dir.resolve(hd); if (parts) { await listFolder(); await openFolderFile(parts.join('/')); continue; } } catch {} }
      const file = await hd.getFile(), text = await file.text();
      addTab({ key: 'file:' + file.name + ':' + Date.now().toString(36), kind: 'file', name: file.name, path: file.name, handle: hd, mtime: file.lastModified, saved: text }, text);
      try { await kv.set('handle:' + cur.key, hd); } catch {}
    }
    return;
  }
  const input = h('input', { type: 'file', accept: '.mod,.inc,.dyn,.txt', multiple: true });
  input.onchange = async () => { for (const f of input.files) { const text = await f.text(); addTab({ key: 'file:' + f.name + ':' + Date.now().toString(36), kind: 'file', name: f.name, path: f.name, handle: null, saved: text }, text); } };
  input.click();
}
async function newFile(inFolder = false) {
  let name = await promptBox('New .mod file', 'File name', 'model.mod'); if (!name) return;
  if (!/\.\w+$/.test(name)) name += '.mod';
  if (inFolder && folder.dir && folder.granted) {
    if (folder.files.some(f => f.path.toLowerCase() === name.toLowerCase())) return toast(`${name} already exists in the folder.`, 'err');
    try { const parts = name.split('/'); let dir = folder.dir; for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true }); const hd = await dir.getFileHandle(parts.pop(), { create: true }); const w = await hd.createWritable(); await w.write(headerTemplate()); await w.close(); await listFolder(); await openFolderFile(name); }
    catch (e) { toast(`Could not create ${name}: ${e.message}`, 'err'); }
    return;
  }
  addTab({ key: 'new:' + Date.now().toString(36), kind: 'new', name, path: name, saved: '' }, headerTemplate());
}

// ---- saving ----------------------------------------------------------------------------------------------------
async function save() {
  const tab = cur; if (!tab) return;
  const text = view.state.doc.toString();
  try {
    if (tab.kind === 'folder' && !tab.handle) { if (!folder.granted) await reconnect(); const f = folder.files.find(x => x.path === tab.path); if (f) { tab.handle = f.handle; tab.mtime = 0; } }
    if (tab.kind === 'project') { await bridge.write(tab, text); }
    else if (tab.handle) {
      if (tab.kind === 'folder' && !folder.granted && !(await permission(folder.dir, true))) throw new Error('the folder is not connected');
      const disk = await tab.handle.getFile();
      if (tab.mtime && disk.lastModified > tab.mtime + 1 && (await disk.text()) !== tab.saved && !(await confirmBox('Changed outside', `${tab.name} was changed outside the notepad (in MATLAB?) since you opened it. Save over it?`, 'Save over it', true))) return;
      const w = await tab.handle.createWritable(); await w.write(text); await w.close();
      tab.mtime = (await tab.handle.getFile()).lastModified;
      if (tab.kind === 'folder') folder.cache.set(tab.path, text);
    } else return saveAs();
    tab.saved = text; tab.savedAt = Date.now(); await kv.del('draft:' + tab.key); drawSave(); drawTabs(); refreshTitle();
  } catch (e) { setSave('err', `Not saved: ${e.message}`); toast(`Could not save ${tab.name}: ${e.message}`, 'err'); }
}
// a copy of the text as a .txt file (to send, print or keep); the open file is not changed and stays the open file
async function saveTxt() {
  const tab = cur; if (!tab) return;
  const text = view.state.doc.toString(), name = tab.name.replace(/\.[^.]*$/, '') + '.txt';
  if (folder.dir && folder.granted) {
    const n = await promptBox(`Save a copy as .txt in “${folder.dir.name}”`, 'File name', name); if (!n) return;
    const fn = /\.txt$/i.test(n) ? n : n + '.txt';
    try {
      let exists = false; try { await folder.dir.getFileHandle(fn); exists = true; } catch {}
      if (exists && !(await confirmBox('Replace?', `${fn} already exists in the folder. Replace it?`, 'Replace', true))) return;
      const hd = await folder.dir.getFileHandle(fn, { create: true }); const w = await hd.createWritable(); await w.write(text); await w.close();
      saveTxt.last = fn; toast(`Saved a copy as ${fn} in ${folder.dir.name}.`);
    } catch (e) { toast(`Could not save ${fn}: ${e.message}`, 'err'); }
    return;
  }
  if (window.showSaveFilePicker) {
    let hd; try { hd = await window.showSaveFilePicker({ id: 'stochatex-txt', suggestedName: name, types: [{ description: 'Text file', accept: { 'text/plain': ['.txt'] } }] }); } catch { return; }
    try { const w = await hd.createWritable(); await w.write(text); await w.close(); toast(`Saved a copy as ${hd.name}.`); } catch (e) { toast(`Could not save: ${e.message}`, 'err'); }
    return;
  }
  download(new Blob([text], { type: 'text/plain' }), name);
}
async function saveAs() {
  const tab = cur; if (!tab) return;
  const text = view.state.doc.toString();
  if (folder.dir && folder.granted && tab.kind !== 'folder') {
    const name = await promptBox(`Save in “${folder.dir.name}”`, 'File name in the MATLAB folder', tab.name); if (!name) return;
    if (folder.files.some(f => f.path === name) && !(await confirmBox('Replace?', `${name} already exists in the folder. Replace it?`, 'Replace', true))) return;
    try { const hd = await folder.dir.getFileHandle(name, { create: true }); const w = await hd.createWritable(); await w.write(text); await w.close(); await listFolder();
      Object.assign(tab, { kind: 'folder', key: 'folder:' + name, name: name.split('/').pop(), path: name, handle: hd, mtime: (await hd.getFile()).lastModified, saved: text });
      drawTabs(); drawSave(); persistTabs(); toast(`Saved as ${name} in ${folder.dir.name}.`); } catch (e) { toast(`Could not save: ${e.message}`, 'err'); }
    return;
  }
  if (window.showSaveFilePicker) {
    let hd; try { hd = await window.showSaveFilePicker({ id: 'stochatex-mod', suggestedName: tab.name, types: [{ description: 'Dynare file', accept: { 'text/plain': ['.mod', '.inc'] } }] }); } catch { return; }
    const w = await hd.createWritable(); await w.write(text); await w.close();
    Object.assign(tab, { kind: 'file', handle: hd, name: hd.name, path: hd.name, mtime: (await hd.getFile()).lastModified, saved: text });
    try { await kv.set('handle:' + tab.key, hd); } catch {}
    drawTabs(); drawSave(); persistTabs(); return;
  }
  download(new Blob([text], { type: 'text/plain' }), tab.name); tab.saved = text; drawSave(); drawTabs();
}
let draftT = 0;
function changed() {
  drawSave(); drawTabs();
  clearTimeout(draftT); const tab = cur;
  draftT = setTimeout(() => { if (!tab) return; const text = tab === cur ? view.state.doc.toString() : tab.state.doc.toString(); if (text !== tab.saved) kv.set('draft:' + tab.key, { text, saved: tab.saved }); else kv.del('draft:' + tab.key); }, 500);
}
function setSave(state, text) { const el = $('saveState'); el.dataset.state = state; el.textContent = text; }
function drawSave() {
  if (!cur) return setSave('', '');
  const dirty = view.state.doc.toString() !== cur.saved;
  const where = cur.kind === 'folder' ? `in ${folder.dir?.name || 'the folder'}` : cur.kind === 'project' ? `in the StochaTeX project${cur.project ? ' “' + cur.project + '”' : ''}` : cur.kind === 'file' ? 'to the file' : '';
  setSave(dirty ? 'unsaved' : '', dirty ? 'Not saved' : cur.kind === 'new' ? 'Not saved yet' : `Saved ${where}`);
  $('saveBtn').disabled = !dirty && cur.kind !== 'new';
}
async function persistTabs() {
  await kv.set('tabs', tabs.map(x => ({ key: x.key, kind: x.kind, name: x.name, path: x.path, pid: x.pid, project: x.project, ppath: x.ppath })));
}
// a file changed outside (MATLAB's editor): reload it when the window comes back, or ask if there are edits here
async function refreshTab(tab, quiet = false) {
  if (!tab.handle || (tab.kind === 'folder' && !folder.granted)) return;
  let file; try { file = await tab.handle.getFile(); } catch { return; }
  if (!tab.mtime || file.lastModified <= tab.mtime) return;
  const disk = await file.text(); tab.mtime = file.lastModified;
  if (disk === tab.saved) return;
  const here = tab === cur ? view.state.doc.toString() : tab.state.doc.toString();
  if (here !== tab.saved && !(await confirmBox('Changed outside', `${tab.name} was changed outside the notepad, and it also has unsaved changes here. Load the version from the disk (your changes here are lost)?`, 'Load from disk', true))) return;
  tab.saved = disk;
  if (tab === cur) { const sel = view.state.selection.main.head; view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: disk }, selection: { anchor: Math.min(sel, disk.length) } }); }
  else tab.state = newState(disk);
  if (tab.kind === 'folder') folder.cache.set(tab.path, disk);
  drawSave(); drawTabs(); if (!quiet) toast(`${tab.name} changed outside: loaded the new version.`);
}
addEventListener('focus', async () => { for (const tb of [...tabs]) await refreshTab(tb); if (folder.granted) listFolder(); });
addEventListener('beforeunload', (e) => { if (tabs.some(x => (x === cur ? view.state.doc.toString() : x.state.doc.toString()) !== x.saved)) { e.preventDefault(); e.returnValue = ''; } });

// ---- a .mod file of a StochaTeX project, through the StochaTeX tab ------------------------------------------------
const bridge = {
  ch: 'BroadcastChannel' in window ? new BroadcastChannel('stochatex-dynpad') : null, waits: new Map(), files: new Map(),
  ask(msg, ms = 2500) { return new Promise((res, rej) => { if (!this.ch) return rej(new Error('this browser cannot link tabs')); const req = Math.random().toString(36).slice(2); this.waits.set(req, { res, rej }); this.ch.postMessage({ ...msg, req }); setTimeout(() => { if (this.waits.delete(req)) rej(new Error('the StochaTeX tab with this project is not open')); }, ms); }); },
  async read(pid, path) { const r = await this.ask({ type: 'read', pid, path }); if (!r.ok) throw new Error(r.error || 'not found'); for (const [p, x] of Object.entries(r.others || {})) this.files.set(pid + ':' + p, x); return r; },
  async write(tab, text) { const r = await this.ask({ type: 'write', pid: tab.pid, path: tab.ppath, text }); if (!r.ok) throw new Error(r.error || 'not saved'); },
};
if (bridge.ch) bridge.ch.onmessage = async (e) => {
  const m = e.data || {};
  if (m.req && bridge.waits.has(m.req) && (m.type === 'file' || m.type === 'written')) { bridge.waits.get(m.req).res(m); bridge.waits.delete(m.req); return; }
  if (m.type === 'open') openProjectFile(m.pid, m.path, m.project);
  if (m.type === 'changed') {
    const tab = tabs.find(x => x.kind === 'project' && x.pid === m.pid && x.ppath === m.path); if (!tab || m.text === tab.saved) return;
    const here = tab === cur ? view.state.doc.toString() : tab.state.doc.toString();
    if (here !== tab.saved) return toast(`${tab.name} changed in StochaTeX too. Saving here replaces that version.`);
    tab.saved = m.text; if (tab === cur) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: m.text } }); else tab.state = newState(m.text); drawSave();
  }
};
async function openProjectFile(pid, path, project) {
  const open = tabs.find(x => x.kind === 'project' && x.pid === pid && x.ppath === path); if (open) return switchTo(open);
  try { const r = await bridge.read(pid, path); addTab({ key: `project:${pid}:${path}`, kind: 'project', name: path.split('/').pop(), path, ppath: path, pid, project: r.project || project, saved: r.text }, r.text); }
  catch (e) { toast(`Could not open ${path} from StochaTeX: ${e.message}.`, 'err'); }
}

// ---- drawing: tabs, welcome, outline, problems, counts, cursor --------------------------------------------------------
function drawTabs() {
  $('tabs').replaceChildren(...tabs.map(tb => {
    const dirty = (tb === cur ? view.state.doc.toString() : tb.state.doc.toString()) !== tb.saved;
    const b = h('div', { class: 'dp-tab', role: 'tab', tabindex: 0, 'aria-selected': String(tb === cur), title: `${tb.path} · ${tb.kind === 'folder' ? 'MATLAB folder' : tb.kind === 'project' ? 'StochaTeX project' + (tb.project ? ' “' + tb.project + '”' : '') : tb.kind === 'file' ? 'a file on this computer' : 'not saved yet'}`, onClick: () => switchTo(tb), onKeydown: (e) => { if (e.key === 'Enter') switchTo(tb); } },
      tb.kind === 'project' ? h('span', { class: 'src' }, '§') : null, h('span', { class: 'nm' }, tb.name), dirty ? h('span', { class: 'dot', title: 'Not saved' }) : null,
      h('button', { class: 'x', title: 'Close (Alt+W)', 'aria-label': 'Close ' + tb.name, onClick: (e) => { e.stopPropagation(); closeTab(tb); } }, icon('close', 12)));
    return b;
  }));
}
function drawWelcome() {
  $('editor').querySelector('.dp-welcome')?.remove();
  if (tabs.length) return;
  $('editor').append(h('div', { class: 'dp-welcome' }, h('div', {},
    h('h1', {}, 'Dynare notepad'),
    h('p', {}, 'A light editor for your .mod files: colours, autocomplete, and checks as you type for a missing ;, a missing * before a bracket, wrong capitals and more.'),
    h('div', { class: 'row' },
      window.showDirectoryPicker ? h('button', { class: 'primary', onClick: () => (folder.dir && !folder.granted ? reconnect() : pickFolder()) }, icon('folder'), folder.dir && !folder.granted ? `Reconnect “${folder.dir.name}”` : 'Link the MATLAB folder') : null,
      h('button', { onClick: openPicker }, 'Open a .mod file'), h('button', { onClick: () => newFile(!!(folder.dir && folder.granted)) }, 'New file')),
    h('p', { style: { fontSize: '12px', marginTop: '14px' } }, window.showDirectoryPicker ? 'With the folder linked, Ctrl+S saves straight into it, so MATLAB sees the change at once.' : 'Saving straight into a folder needs Chrome or Edge; here Save downloads the file.'))));
}
function drawOutline() {
  const el = $('outline'); if (el.hidden) return;
  const r = cur?.result;
  if (!r || !r.outline.length) { el.replaceChildren(h('div', { class: 'o-head' }, 'Outline'), h('div', { class: 'o-empty' }, 'Blocks and equations appear here.')); return; }
  el.replaceChildren(h('div', { class: 'o-head' }, 'Outline'), ...r.outline.map(o => h('button', { class: 'o-' + o.kind, title: o.label, onClick: () => { view.dispatch({ selection: { anchor: o.from }, effects: EditorView.scrollIntoView(o.from, { y: 'start', yMargin: 40 }) }); view.focus(); } }, o.label)));
}
$('outlineBtn').append(icon('outline'));
$('outlineBtn').onclick = () => { const el = $('outline'); el.hidden = !el.hidden; $('outlineBtn').setAttribute('aria-pressed', String(!el.hidden)); $('outlineBtn').classList.toggle('on', !el.hidden); prefs.set('outline', !el.hidden); drawOutline(); view.requestMeasure(); };
if (prefs.get('outline', false)) { $('outline').hidden = false; $('outlineBtn').classList.add('on'); }
let problemsOpen = prefs.get('problemsOpen', true);
function drawProblems() {
  const el = $('problems'), ds = cur?.result?.diagnostics || [];
  if (!ds.length) { el.hidden = true; el.replaceChildren(); view.requestMeasure(); return; }
  const n = (s) => ds.filter(d => d.severity === s).length, ne = n('error'), nw = n('warning'), ni = n('info');
  const groupFix = (group, label) => {
    const list = ds.filter(d => d.group === group && d.fixes[0]); if (list.length < 2) return null;
    return h('button', { title: 'Apply the first fix of each, in one step (Ctrl+Z undoes it)', onClick: () => { const seen = new Set(), changes = []; for (const d of list) for (const c of d.fixes[0].changes) { const k = c.from + ':' + c.to; if (!seen.has(k)) { seen.add(k); changes.push(c); } } view.dispatch({ changes: changes.sort((a, b) => a.from - b.from), userEvent: 'input.fix' }); view.focus(); toast(`${label}: ${list.length} places.`); } }, `${label} (${list.length})`);
  };
  const bar = h('div', { class: 'p-bar' },
    h('button', { class: 'ghost icon-only', title: problemsOpen ? 'Hide the list' : 'Show the list', 'aria-label': 'Show or hide the list', onClick: () => { problemsOpen = !problemsOpen; prefs.set('problemsOpen', problemsOpen); drawProblems(); } }, icon('chevron', 14)),
    ne ? h('b', { class: 'n-err' }, `${ne} error${ne > 1 ? 's' : ''}`) : null, nw ? h('b', { class: 'n-warn' }, `${nw} slip${nw > 1 ? 's' : ''}`) : null, ni ? h('span', { class: 'n-info' }, `${ni} note${ni > 1 ? 's' : ''}`) : null,
    h('span', { class: 'n-info' }, `· Alt+N: next`),
    groupFix('semi', 'Add all missing ;'), groupFix('star', 'Insert all missing *'));
  const list = problemsOpen ? h('div', { class: 'p-list' }, ds.map(d => h('button', { class: 'p-row', title: d.message, onClick: () => { view.dispatch({ selection: { anchor: d.from, head: d.to }, scrollIntoView: true }); view.focus(); } },
    h('span', { class: 'sev ' + d.severity }), h('span', { class: 'ln' }, 'line ' + view.state.doc.lineAt(Math.min(d.from, view.state.doc.length)).number), h('span', { class: 't' }, d.title)))) : null;
  el.replaceChildren(bar, list || ''); el.hidden = false; view.requestMeasure();
}
function drawCounts() {
  const s = cur?.result?.stats; const el = $('counts');
  if (!s) return el.replaceChildren();
  const bad = s.equations !== s.endogenous && s.equations > 0;
  el.replaceChildren(h('span', { class: bad ? 'bad' : '' }, h('b', {}, s.equations), ` equation${s.equations === 1 ? '' : 's'} · `, h('b', {}, s.endogenous), ` variable${s.endogenous === 1 ? '' : 's'}`), ` · ${s.shocks} shock${s.shocks === 1 ? '' : 's'} · ${s.parameters} parameter${s.parameters === 1 ? '' : 's'}`);
}
function drawCursor(state) { const p = state.selection.main.head, l = state.doc.lineAt(p); $('cursorPos').textContent = `Line ${l.number}, column ${p - l.from + 1}`; }

// ---- tools: rename, go to line, tidy, copy as LaTeX ---------------------------------------------------------------------
async function renameSymbol() {
  if (!cur) return;
  const text = view.state.doc.toString(), pos = view.state.selection.main.head;
  const tok = tokenize(text).find(x => x.t === 'id' && x.from <= pos && pos <= x.to);
  const syms = cur.result?.symbols;
  if (!tok || !syms?.has(tok.v)) return toast('Put the cursor on a declared name (a variable, shock or parameter), then press F2.');
  const to = await promptBox(`Rename ${tok.v}`, `New name for ${tok.v} (everywhere in this file${cur.kind === 'folder' ? ' and the files it @#includes' : ''})`, tok.v);
  if (!to || to === tok.v) return;
  if (!/^[A-Za-z_]\w*$/.test(to)) return toast('A name starts with a letter and has only letters, digits and _.', 'err');
  if (syms.has(to)) return toast(`${to} is already declared.`, 'err');
  const changes = (src) => tokenize(src).filter(x => x.t === 'id' && x.v === tok.v).map(x => ({ from: x.from, to: x.to, insert: to }));
  const here = changes(text); view.dispatch({ changes: here, userEvent: 'input.rename' });
  let more = 0;
  if (cur.kind === 'folder') {
    for (const inc of cur.result?.macro?.includes || []) {
      if (!inc.found) continue; const dir = cur.path.includes('/') ? cur.path.slice(0, cur.path.lastIndexOf('/') + 1) : '';
      const p = [dir + inc.name, inc.name].find(x => folder.cache.has(x)); if (!p) continue;
      const src = folder.cache.get(p), ch = changes(src); if (!ch.length) continue;
      const back = cur; await openFolderFile(p); view.dispatch({ changes: ch, userEvent: 'input.rename' }); more += ch.length; switchTo(back);
    }
  }
  toast(`Renamed ${here.length + more} place${here.length + more === 1 ? '' : 's'}` + (more ? ` (${more} in included files, opened and not saved yet)` : '') + '. Ctrl+Z undoes it.');
}
async function goToLine() {
  const n = await promptBox('Go to line', `Line (1–${view.state.doc.lines})`, ''); if (!n) return;
  const k = Math.max(1, Math.min(view.state.doc.lines, parseInt(n, 10) || 1)), l = view.state.doc.line(k);
  view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); view.focus();
}
// Tidy: trailing spaces; inside blocks, two spaces of indent and end; at the margin; one model equation per line;
// spaces around the = of an equation or a value. Nothing else changes, and Ctrl+Z undoes it.
function tidy() {
  const doc = view.state.doc, r = cur?.result; if (!r) return;
  const inBlock = (pos) => r.blocks.find(b => b.from < pos && pos < b.to);
  const changes = []; let n = 0;
  for (let i = 1; i <= doc.lines; i++) {
    const l = doc.line(i); let s = l.text;
    if (/^\s*@#/.test(s) || /^\s*(\/\/|%)/.test(s)) { const t2 = s.replace(/\s+$/, ''); if (t2 !== s) { changes.push({ from: l.from, to: l.to, insert: t2 }); n++; } continue; }
    const b = inBlock(l.from + (s.length - s.trimStart().length));
    let out = s.replace(/\s+$/, '');
    if (b && b.kind !== 'verbatim') {
      const body = out.trim();
      if (/^end\s*;/.test(body) || !body) out = body;
      else {
        let x = body;
        const code = x.replace(/\/\/.*$|%.*$/, ''), comment = x.slice(code.length);
        const eqSpace = (x) => ((b.kind === 'model' || b.kind === 'assign') && !/==|<=|>=|!=/.test(x) && (x.match(/=/g) || []).length === 1 ? x.replace(/\s*=\s*/, ' = ') : x);
        let parts = b.kind === 'model' && !/\[/.test(code) ? code.split(/;\s*(?=\S)/) : [code];
        let c2 = parts.map(eqSpace).join(';\n  ');
        x = c2.trimEnd() + (comment ? ' ' + comment.trim() : '');
        out = '  ' + x;
      }
    }
    if (out !== s) { changes.push({ from: l.from, to: l.to, insert: out }); n++; }
  }
  if (!changes.length) return toast('Nothing to tidy.');
  view.dispatch({ changes, userEvent: 'input.tidy' }); toast(`Tidied ${n} line${n === 1 ? '' : 's'}. Ctrl+Z undoes it.`);
}
function copyLatex() {
  if (!cur) return;
  const text = view.state.doc.toString(), sel = view.state.selection.main;
  let model; try { model = parseMod(text); } catch (e) { return toast('Could not read the file: ' + e.message, 'err'); }
  let src = sel.empty ? null : text.slice(sel.from, sel.to);
  if (!src) { const l = view.state.doc.lineAt(sel.head); src = l.text; }
  const p = makePrinter(model);
  const rows = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(\/\/|%).*$/gm, '').split(';').map(x => x.replace(/^\s*\[[^\]]*\]/, '').trim()).filter(x => x && !x.startsWith('#') && !/^(model|end)\b/.test(x));
  if (!rows.length) return toast('Select model equations (or put the cursor on one), then copy them as LaTeX.');
  const out = [];
  for (const r of rows) { try { let b = p.equation(r.replace(/\s+/g, ' ')); if (!b.includes('&=')) b += ' &= 0'; out.push('  ' + b); } catch { out.push('  % could not convert: ' + r); } }
  const tex = out.length === 1 ? `\\begin{equation}\n${out[0].replace(' &=', ' =')}\n\\end{equation}` : `\\begin{align}\n${out.join(' \\\\\n')}\n\\end{align}`;
  copyLatex.last = tex;
  navigator.clipboard?.writeText(tex).then(() => toast(`Copied ${out.length} equation${out.length === 1 ? '' : 's'} as LaTeX.`), () => modal({ title: 'LaTeX', body: h('textarea', { style: { width: '100%', height: '30vh', font: '12px var(--mono)' } }, tex), buttons: [{ label: 'Close' }] }));
}
const VIEWS = [['columns', 'Columns', 'Blocks with neat rows (# · description · name · value)'], ['plain', 'Plain text', 'The whole file as plain text']];
function drawViewSwitch() {
  const now = viewMode();
  $('viewSw').replaceChildren(...VIEWS.map(([k, label, title]) => h('button', { class: now === k ? 'primary' : '', 'aria-pressed': String(now === k), title: `${title} (${MOD}+Shift+B switches)`, onClick: () => toggleCards(k) }, label)));
}
function toggleCards(to) {
  const order = ['columns', 'plain'], now = viewMode(), next = typeof to === 'string' ? to : order[(order.indexOf(now) + 1) % 2];
  prefs.set('view', next); if (next === 'plain') view.dispatch({ effects: unfoldAll(view.state) });
  if (cur?.result) view.dispatch({ effects: [setSyms.of(symbolDecorations(view.state.doc.toString(), cur.result)), setRows.of({ rows: cur.result.rows, result: cur.result })] });
  drawCardsNow(); drawViewSwitch(); view.requestMeasure();
  if (typeof to !== 'string') toast({ columns: 'Columns', plain: 'Plain text' }[next]);
}
const unfoldAll = (state) => { const out = []; foldedRanges(state).between(0, state.doc.length, (a, b) => { out.push(unfoldEffect.of({ from: a, to: b })); }); return out; };
async function makeLabels() {
  const r = cur?.result; if (!r) return;
  const changes = commentsToLongNames(view.state.doc.toString(), r);
  const n = changes.length / 2;
  if (!n) return toast('No comment descriptions to turn into labels (or every name already has a long_name).');
  if (!(await confirmBox('Make these Dynare labels', `${n} description${n === 1 ? '' : 's'} from comments become long_name='…' after the name (a typed number stays in the comment). Dynare then uses them in its output and LaTeX tables. Ctrl+Z undoes it.`, 'Make labels'))) return;
  view.dispatch({ changes: changes.sort((a, b) => a.from - b.from), userEvent: 'input.labels' }); view.focus();
}
function titleSection() {
  if (!cur) return;
  const hd = cur.result?.header;
  if (hd) { view.dispatch({ effects: EditorView.scrollIntoView(hd.from, { y: 'start' }) }); return; }
  const t = headerTemplate(), at = /^\s*$/.test(view.state.doc.toString()) ? 0 : 0;
  view.dispatch({ changes: { from: at, insert: t }, selection: { anchor: at + t.indexOf('Title of the model'), head: at + t.indexOf('Title of the model') + 18 }, userEvent: 'input.title' });
  view.focus(); toast('Title section added: write the title, then the other lines. Ctrl+Z removes it.');
}
function checksOff() {
  const all = [...offAll()], file = cur ? [...offFile(cur)] : [];
  if (!all.length && !file.length) return toast('No checks are switched off.');
  const row = (rule, scope) => h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', margin: '4px 0' } }, h('code', {}, rule), h('span', { class: 'muted' }, scope === 'all' ? 'all files' : 'this file'), h('span', { class: 'spacer', style: { flex: 1 } }),
    h('button', { class: 'small', onClick: (e) => { const k = scope === 'all' ? 'off' : 'off:' + cur.key, s = new Set(prefs.get(k, [])); s.delete(rule); prefs.set(k, [...s]); e.target.closest('div').remove(); forceLinting(view); } }, 'Switch on'));
  modal({ title: 'Checks switched off', body: h('div', {}, ...all.map(r => row(r, 'all')), ...file.map(r => row(r, 'file'))), buttons: [{ label: 'Close' }] });
}
function help() {
  const keys = [['Ctrl+S', 'Save (into the MATLAB folder when linked)'], ['Ctrl+Shift+S', 'Save as'], ['Ctrl+O', 'Open a file'], ['Ctrl+Space', 'Suggestions'], ['Tab', 'Accept a suggestion'], ['Alt+N', 'Next problem'], ['F2', 'Rename the name under the cursor'], ['Ctrl+F / Ctrl+H', 'Find / replace'], ['Ctrl+G', 'Go to line'], ['Ctrl+/', 'Comment out lines (//)'], ['Ctrl+= / Ctrl+-', 'Bigger / smaller text'], ['Alt+W', 'Close the file']];
  modal({ title: 'Dynare notepad', wide: true, body: h('div', { class: 'dp-help' },
    h('p', {}, 'Colours: ', h('span', { class: 'cm-dy-endo' }, 'variables'), ', ', h('span', { class: 'cm-dy-exo' }, 'shocks'), ', ', h('span', { class: 'cm-dy-param' }, 'parameters'), ', ', h('span', { class: 'cm-dy-local' }, '# locals'), '. Leads and lags such as (+1) are drawn small. A name that keeps the plain colour is not declared.'),
    h('p', {}, 'Underlines: red = Dynare would stop; orange = a slip (it may run, but probably not as meant); grey = a question. Hover for the reason and a fix. These are StochaTeX’s own checks; Dynare has the final word.'),
    h('table', {}, keys.map(([k, d]) => h('tr', {}, h('td', {}, h('kbd', {}, k.replace(/Ctrl/g, MOD))), h('td', {}, d))))), buttons: [{ label: 'Close' }] });
}
$('openBtn').append(icon('files'), h('span', { class: 'lbl' }, 'Open'));
$('openBtn').onclick = () => menu($('openBtn'), [
  ...(folder.granted && folder.files.length ? [{ heading: folder.dir.name }, ...folder.files.slice(0, 30).map(f => ({ label: f.path, onClick: () => openFolderFile(f.path) })), '-'] : []),
  { label: 'Open a file from the computer…', hint: `${MOD}+O`, onClick: openPicker },
  { label: folder.dir ? (folder.granted ? 'Link another MATLAB folder…' : `Reconnect “${folder.dir.name}”`) : 'Link the MATLAB folder…', disabled: !window.showDirectoryPicker, onClick: () => (folder.dir && !folder.granted ? reconnect() : pickFolder()) },
  { label: 'New file…', onClick: () => newFile(!!(folder.dir && folder.granted)) },
]);
$('saveBtn').onclick = save;
$('moreBtn').append(icon('more'));
$('moreBtn').onclick = () => menu($('moreBtn'), [
  { label: 'Save as…', hint: `${MOD}+⇧+S`, onClick: saveAs, disabled: !cur }, { label: 'Save a copy as .txt…', title: 'The same text in a .txt file; this file stays as it is', onClick: saveTxt, disabled: !cur }, { label: 'Download', onClick: () => cur && download(new Blob([view.state.doc.toString()], { type: 'text/plain' }), cur.name), disabled: !cur },
  '-', { label: 'Tidy the layout', title: 'Indent blocks, one equation per line, spaces around =', onClick: tidy, disabled: !cur },
  { label: 'Copy as LaTeX', title: 'The selected equations (or the one at the cursor), for the paper', onClick: copyLatex, disabled: !cur },
  { label: 'Rename a name…', hint: 'F2', onClick: renameSymbol, disabled: !cur }, { label: 'Go to line…', hint: `${MOD}+G`, onClick: goToLine, disabled: !cur },
  { label: cur?.result?.header ? 'Go to the title section' : 'Add a title section', title: 'A ruled comment block at the top: title, what the model is about, author, university, date', onClick: titleSection, disabled: !cur },
  { label: 'Make these Dynare labels…', title: 'C // consumption becomes C (long_name=\'consumption\'): Dynare then shows the description in its output', onClick: makeLabels, disabled: !cur },
  '-', { heading: `View (${MOD}+⇧+B switches)` },
  { label: (viewMode() === 'columns' ? '✓ ' : '') + 'Columns', title: 'Blocks with neat rows: # · name · description …; the line you edit shows its text', onClick: () => toggleCards('columns') },
  { label: (viewMode() === 'plain' ? '✓ ' : '') + 'Plain text', onClick: () => toggleCards('plain') },
  { label: (prefs.get('labels', true) ? '✓ ' : '') + 'Numbers and descriptions', title: 'variable 1, eq. 3 …, and comments read as descriptions', onClick: () => { prefs.set('labels', !prefs.get('labels', true)); if (cur?.result) view.dispatch({ effects: setSyms.of(symbolDecorations(view.state.doc.toString(), cur.result)) }); } },
  { label: (prefs.get('wrap', false) ? '✓ ' : '') + 'Wrap long lines', onClick: () => { const w = !prefs.get('wrap', false); prefs.set('wrap', w); view.dispatch({ effects: wrapC.reconfigure(w ? EditorView.lineWrapping : []) }); } },
  { label: (prefs.get('numbers', true) ? '✓ ' : '') + 'Line numbers', onClick: () => { const w = !prefs.get('numbers', true); prefs.set('numbers', w); view.dispatch({ effects: numC.reconfigure(w ? lineNumbers() : []) }); } },
  { label: 'Bigger text', hint: `${MOD}+=`, onClick: () => fontSize(1) }, { label: 'Smaller text', hint: `${MOD}+-`, onClick: () => fontSize(-1) },
  { label: 'Comments: ' + { light: 'light', medium: 'medium', dark: 'dark' }[prefs.get('comments', 'medium')] + '…', title: 'How strong comments and descriptions look', onClick: () => menu($('moreBtn'), [{ heading: 'Comments' },
    ...[['light', 'Light (faint)'], ['medium', 'Medium'], ['dark', 'Dark (like the code)']].map(([k, l]) => ({ label: (prefs.get('comments', 'medium') === k ? '✓ ' : '') + l, onClick: () => { prefs.set('comments', k); applyComments(); } })),
    '-', { label: (prefs.get('commentItalic', true) ? '✓ ' : '') + 'In italics', onClick: () => { prefs.set('commentItalic', !prefs.get('commentItalic', true)); applyComments(); } }]) },
  { label: 'Checks switched off…', onClick: checksOff },
  '-', { label: 'Keys and colours', onClick: help }, { label: 'Open StochaTeX', onClick: () => window.open('../', 'stochatex') },
]);

// ---- start: the folder, the tabs and the unsaved text from last time; a file asked for in the address -------------------
// a newer notepad on the site: say so, with Reload (unsaved text is kept in the browser, so reloading is safe)
async function checkVersion() {
  const mine = document.querySelector('meta[name="stx-version"]')?.content; if (!mine || $('updBar')) return;
  try { const v = (await (await fetch('../version.json', { cache: 'no-store' })).json()).v; if (v && v !== mine) document.body.insertBefore(h('div', { id: 'updBar', class: 'dp-bar' }, 'A newer version of the notepad is ready.', h('button', { class: 'primary', onClick: () => location.reload() }, 'Reload'), h('span', { class: 'muted' }, 'Unsaved text is kept.')), document.querySelector('.dp-main')); } catch {}
}
addEventListener('focus', checkVersion); setInterval(checkVersion, 10 * 60 * 1000);
(async function start() {
  drawFolder(); drawWelcome(); drawViewSwitch();
  const dir = await kv.get('folder');
  if (dir) { folder.dir = dir; folder.granted = await permission(dir, false); if (folder.granted) await listFolder(); drawFolder(); drawWelcome(); }
  const saved = (await kv.get('tabs')) || [];
  for (const s of saved) {
    const draft = await kv.get('draft:' + s.key);
    try {
      if (s.kind === 'folder') {
        if (!folder.granted) { if (draft) addTab({ ...s, handle: null, saved: draft.saved, waiting: true }, draft.text); continue; }
        const f = folder.files.find(x => x.path === s.path); if (!f) { if (draft) addTab({ ...s, kind: 'new', saved: '' }, draft.text); continue; }
        const file = await f.handle.getFile(), disk = await file.text();
        addTab({ ...s, handle: f.handle, mtime: file.lastModified, saved: disk }, draft && draft.text !== disk ? draft.text : disk);
      } else if (s.kind === 'file') {
        const hd = await kv.get('handle:' + s.key); let disk = draft?.saved ?? '', mtime = 0, ok = false;
        if (hd && await permission(hd, false).catch(() => false)) { try { const file = await hd.getFile(); disk = await file.text(); mtime = file.lastModified; ok = true; } catch {} }
        if (ok || draft) addTab({ ...s, handle: ok ? hd : null, mtime, saved: disk }, draft?.text ?? disk);
      } else if (s.kind === 'project') {
        if (draft) addTab({ ...s, saved: draft.saved }, draft.text);
        else { try { const r = await bridge.read(s.pid, s.ppath); addTab({ ...s, saved: r.text }, r.text); } catch {} }
      } else if (draft) addTab({ ...s, saved: draft.saved ?? '' }, draft.text);
    } catch (e) { console.warn('could not reopen', s.path, e); }
  }
  // a folder tab restored before the folder was reconnected: fill it in when it is
  const q = new URLSearchParams(location.search);
  if (q.get('project') && q.get('file')) { await openProjectFile(q.get('project'), q.get('file'), q.get('name')); window.history.replaceState(null, '', location.pathname); }
  else { const a = tabs.find(x => x.key === prefs.get('active')); if (a) switchTo(a); }
  drawWelcome();
  window.__dynpad = { saveTxt, titleSection, toggleCards, makeLabels, view, tabs: () => tabs, cur: () => cur, folder, result: () => cur?.result, lint: lintMod, linkFolder, openFolderFile, save, tidy, copyLatex, refresh: async () => { for (const tb of [...tabs]) await refreshTab(tb); }, open: (name, text) => addTab({ key: 'new:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind: 'new', name, path: name, saved: '' }, text) };
  document.body.classList.add('ready');
})();
