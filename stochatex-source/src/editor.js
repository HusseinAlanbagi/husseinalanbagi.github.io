// The source editor (CodeMirror 6).
import { EditorState, Compartment, EditorSelection, StateEffect, StateField, Prec, RangeSetBuilder, Annotation, Transaction, Facet } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor, highlightSpecialChars, rectangularSelection, Decoration, ViewPlugin, WidgetType, hoverTooltip, showTooltip, showPanel } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment, undo } from '@codemirror/commands';
import { StreamLanguage, syntaxHighlighting, HighlightStyle, bracketMatching, indentOnInput, foldGutter, foldKeymap, indentUnit } from '@codemirror/language';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, snippet, snippetCompletion, startCompletion, acceptCompletion } from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches, openSearchPanel } from '@codemirror/search';
import { findBar } from './findbar.js';
import { setDiagnostics, lintGutter } from '@codemirror/lint';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { tags as t } from '@lezer/highlight';

// Everything modules may need from CodeMirror, so they never have to bundle their own copy.
// which editor a state belongs to: 'main', or 'pane' for the split screen's second pane (modules that keep one
// editing session, such as a table being edited, draw it only in the editor where it was opened)
const viewId = Facet.define({ combine: (v) => v[0] || 'main' });
export const cm = { viewId, undo, EditorState, Transaction, Compartment, EditorSelection, StateEffect, StateField, Prec, RangeSetBuilder, EditorView, keymap, Decoration, ViewPlugin, WidgetType, hoverTooltip, showTooltip, snippet, snippetCompletion, startCompletion, setDiagnostics, openSearchPanel };

const light = HighlightStyle.define([
  { tag: [t.keyword, t.tagName], color: 'var(--syn-cmd)' }, { tag: t.comment, color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [t.string, t.atom], color: 'var(--syn-arg)' }, { tag: [t.number, t.variableName], color: 'var(--syn-math)' },
  { tag: [t.bracket, t.brace], color: 'var(--syn-brace)' }, { tag: t.meta, color: 'var(--syn-math)' }, { tag: t.invalid, color: 'var(--err)' },
]);
const baseTheme = EditorView.theme({
  '&': { height: '100%', fontSize: 'var(--ed-size, 14px)', color: 'var(--ink)', backgroundColor: 'var(--paper)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.55' },
  '.cm-content': { padding: '10px 0', caretColor: 'var(--accent)' },
  '.cm-gutters': { backgroundColor: 'var(--paper)', color: 'var(--faint)', border: 'none', borderRight: '1px solid var(--line)' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' }, '.cm-activeLineGutter': { backgroundColor: 'var(--active-line)', color: 'var(--ink)' },
  // The selection is drawn above the text and blended, so it shows on the current line, on the page sheet and over drawn equations.
  '.cm-selectionLayer': { zIndex: '3 !important', mixBlendMode: 'var(--sel-blend, multiply)', pointerEvents: 'none' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionLayer .cm-selectionBackground': { backgroundColor: 'var(--sel) !important', borderRadius: '2px' },
  '.cm-selectionMatch': { backgroundColor: 'transparent', boxShadow: 'inset 0 -2px 0 color-mix(in srgb, var(--accent) 55%, transparent)' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-tooltip': { backgroundColor: 'var(--panel)', color: 'var(--ink)', border: '1px solid var(--line)', borderRadius: '6px', boxShadow: '0 6px 24px rgba(0,0,0,.18)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--accent)', color: '#fff' },
  '.cm-panels': { backgroundColor: 'var(--panel)', color: 'var(--ink)', borderColor: 'var(--line)' },
  '.cm-secline': { display: 'flex', alignItems: 'center', height: '22px', padding: '0 8px', fontFamily: 'var(--ui)', fontSize: '11.5px', backgroundColor: 'var(--paper)', borderBottom: '1px solid var(--line)' },
  '.cm-secbtn': { display: 'inline-flex', alignItems: 'center', gap: '5px', maxWidth: '100%', border: '0', background: 'none', padding: '1px 6px', borderRadius: '5px', color: 'var(--muted)', font: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap', overflow: 'hidden' },
  '.cm-secbtn:hover': { backgroundColor: 'var(--accent-soft)', color: 'var(--ink)' },
  '.cm-sec-cur': { color: 'var(--ink)', fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis' },
  '.cm-sec-par': { overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '45%' }, '.cm-sec-sep, .cm-sec-caret': { opacity: '.6' }, '.cm-sec-caret': { fontSize: '9px' },
  '.cm-sec-none': { fontStyle: 'italic' },
  '.cm-textfield, .cm-button': { backgroundColor: 'var(--paper)', color: 'var(--ink)', border: '1px solid var(--line)', backgroundImage: 'none', borderRadius: '4px' },
  '.cm-flash': { backgroundColor: 'var(--flash)' },
});

export function createEditor(parent, { onChange, onCursor, find }) {
  const fb = findBar(find || { files: () => [], read: () => null, activePath: () => null, onOpenFile: () => {} });
  const moduleComp = new Compartment(), langComp = new Compartment(), wrapComp = new Compartment(), roComp = new Compartment();
  // read-only (the project is being edited in another tab): no typing, and no change from any module either
  let ro = false;
  const roExt = () => ro ? [EditorState.readOnly.of(true), EditorState.transactionFilter.of(tr => tr.docChanged ? [] : tr)] : [];
  const sources = new Set();           // completion sources registered by modules
  let moduleExts = [], view, suppress = false;
  // split screen: extra panes, each with its own file and scroll. A pane on the same file as the main editor
  // shares its text: every change is copied across (syncAnn marks the copies so they are not copied back).
  const owners = new Map();            // module extension -> the module that added it
  const panes = new Set();
  let activePane = null;               // the pane last clicked (null: the main editor)
  const syncAnn = Annotation.define();
  const lockComp = new Compartment();
  const lockExt = (pane) => pane.locked ? [EditorState.readOnly.of(true), EditorState.transactionFilter.of(tr => tr.docChanged && !tr.annotation(syncAnn) ? [] : tr)] : [];
  const paneExts = (pane) => pane.code ? moduleExts.filter(e => owners.get(e) !== 'visual-mode') : moduleExts;
  const copyTo = (target, trs) => {
    for (const tr of trs) if (tr.docChanged && !tr.annotation(syncAnn)) {
      try { target.dispatch({ changes: tr.changes, annotations: [syncAnn.of(true), Transaction.addToHistory.of(false)] }); } catch (e) { console.warn('split sync', e); }
    }
  };
  const states = new Map();            // path -> EditorState
  const snaps = new Map();             // path -> scroll position when the file was left (a CodeMirror scroll snapshot)
  let current = null;

  const complete = async (ctx) => {
    const results = (await Promise.all([...sources].map(async s => { try { return await s(ctx); } catch { return null; } }))).filter(Boolean);
    if (!results.length) return null;
    const from = Math.min(...results.map(r => r.from));
    const first = results.filter(r => r.from === from);
    return { from, options: first.flatMap(r => r.options), validFor: first[0].validFor };
  };
  const flashEffect = StateEffect.define();
  const flashField = StateField.define({
    create: () => Decoration.none,
    update(v, tr) { v = v.map(tr.changes); for (const e of tr.effects) if (e.is(flashEffect)) v = e.value == null ? Decoration.none : Decoration.set([Decoration.line({ class: 'cm-flash' }).range(e.value)]); return v; },
    provide: f => EditorView.decorations.from(f),
  });
  // the section you are reading, in a thin line at the top of each editor ("3.2 Firms"); click it for every section
  let secSrc = null, secVer = 0;
  const secPanel = (path) => showPanel.of((v) => {
    const dom = document.createElement('div'); dom.className = 'cm-secline';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'cm-secbtn'; dom.append(btn);
    let heads = null, hv = -1, timer = 0, shown = '';
    const load = () => { if (!heads || hv !== secVer) { heads = secSrc ? secSrc.headings(path, v.state.doc.toString()) : []; hv = secVer; } return heads; };
    const topLine = () => {
      const r = v.scrollDOM.getBoundingClientRect(), c = v.contentDOM.getBoundingClientRect();
      const pos = v.posAtCoords({ x: c.left + 8, y: Math.max(r.top, c.top) + 24 }, false);
      return v.state.doc.lineAt(pos == null ? 0 : pos).number;
    };
    const draw = () => {
      timer = 0; if (!v.dom.isConnected) return;
      const hs = load();
      if (!hs.length) { dom.style.display = 'none'; return; }
      dom.style.display = '';
      const ln = topLine();
      let cur = -1; for (let i = 0; i < hs.length && hs[i].line <= ln + 1; i++) cur = i;
      const h0 = hs[cur];
      let par = null; if (h0) for (let i = cur - 1; i >= 0; i--) if (hs[i].level < h0.level) { par = hs[i]; break; }
      const key = cur + '|' + (h0 ? h0.num + h0.title : '') + '|' + (par ? par.num + par.title : '');
      if (key === shown) return; shown = key;
      btn.replaceChildren();
      const add = (cls, t) => { const sp = document.createElement('span'); sp.className = cls; sp.textContent = t; btn.append(sp); };
      if (!h0) add('cm-sec-none', 'Before the first section');
      else { if (par) { add('cm-sec-par', (par.num ? par.num + ' ' : '') + par.title); add('cm-sec-sep', '›'); } add('cm-sec-cur', (h0.num ? h0.num + ' ' : '') + h0.title); }
      add('cm-sec-caret', '▾');
      btn.title = 'The section at the top of this pane: click to go to another section';
      btn.dataset.cur = String(cur);
    };
    const soon = (ms = 60) => { if (!timer) timer = setTimeout(draw, ms); };
    const onScroll = () => soon(40);
    v.scrollDOM.addEventListener('scroll', onScroll, { passive: true });
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      const hs = load(); if (!secSrc || !hs.length) return;
      secSrc.menu(btn, hs, +btn.dataset.cur, (h) => {
        const d = v.state.doc, line = d.line(Math.max(1, Math.min(h.line, d.lines)));
        v.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 6 }) });
        v.focus(); shown = ''; soon(80);
      });
    });
    soon(0);
    return {
      dom, top: true,
      update(u) { if (u.docChanged) { heads = null; soon(300); } else if (u.viewportChanged || u.geometryChanged || hv !== secVer) soon(); },
      destroy() { clearTimeout(timer); v.scrollDOM.removeEventListener('scroll', onScroll); },
    };
  });
  const base = (path, pane = null) => [
    secPanel(path),
    lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), history(), drawSelection(), dropCursor(),
    EditorState.allowMultipleSelections.of(true), indentOnInput(), bracketMatching(), closeBrackets(), rectangularSelection(),
    highlightActiveLine(), highlightSelectionMatches(), fb.extension, lintGutter(), flashField,
    indentUnit.of('  '), syntaxHighlighting(light), baseTheme,
    autocompletion({ override: [complete], activateOnTyping: true, maxRenderedOptions: 60 }),
    keymap.of([{ key: 'Tab', run: acceptCompletion }, ...fb.keys, ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
    wrapComp.of(EditorView.lineWrapping),
    langComp.of(/\.(tex|sty|cls|ltx|tikz|bbl|def|clo)$/i.test(path) ? StreamLanguage.define(stex) : []),
    EditorState.languageData.of(() => [{ commentTokens: { line: '%' } }]),
    moduleComp.of(pane ? paneExts(pane) : moduleExts), roComp.of(roExt()), pane ? lockComp.of(lockExt(pane)) : [], pane ? viewId.of('pane') : [],
    pane ? EditorView.updateListener.of((u) => pane.onUpdate(u)) : EditorView.updateListener.of((u) => {
      if (u.docChanged && !suppress) onChange && onChange(current, u.state.doc.toString(), u);
      if (u.selectionSet || u.docChanged) onCursor && onCursor(u.state);
    }),
  ];
  view = new EditorView({ parent, state: EditorState.create({ doc: '', extensions: base('x.tex') }),
    dispatchTransactions: (trs, v) => { v.update(trs); if (!suppress) for (const p of panes) if (p.path === current) copyTo(p.view, trs); } });
  view.contentDOM.addEventListener('focus', () => setActive(null));
  view.dom.addEventListener('pointerdown', () => setActive(null), true);
  new ResizeObserver(() => view.requestMeasure()).observe(parent);

  // the editor the user works in: Ctrl+J, PDF clicks, Find in project and the equation panel follow it
  const activeCbs = new Set();
  function setActive(p) {
    if (activePane === p) return; activePane = p;
    // marked on the editor's container (CodeMirror owns the classes of its own root)
    view.dom.parentElement?.classList.toggle('cm-active-pane', !p && panes.size > 0);
    for (const q of panes) q.view.dom.parentElement?.classList.toggle('cm-active-pane', q === p);
    for (const f of activeCbs) try { f(p); } catch {}
  }
  function refreshSecs() { for (const v of [view, ...[...panes].map(p => p.view)]) try { v.dispatch({}); } catch {} }
  function refreshPanes() { for (const p of panes) try { p.view.dispatch({ effects: moduleComp.reconfigure(paneExts(p)) }); } catch {} }
  const api = {
    view, cm,
    get path() { return current; },
    open(path, text) {
      if (current) { states.set(current, view.state); try { snaps.set(current, view.scrollSnapshot()); } catch {} }
      let st = states.get(path), same = true;
      if (!st || st.doc.toString() !== text) { st = EditorState.create({ doc: text, extensions: base(path) }); same = false; }
      current = path;
      suppress = true; view.setState(st); view.dispatch({ effects: [moduleComp.reconfigure(moduleExts), roComp.reconfigure(roExt())] }); suppress = false;
      // coming back to a file: the same place on screen as when you left it (not the top)
      const snap = same && snaps.get(path); if (snap) { try { view.dispatch({ effects: snap }); } catch {} }
      onCursor && onCursor(view.state); view.requestMeasure();
      for (const p of panes) if (p.path === path) p.adopt();
    },
    forget(path) { states.delete(path); snaps.delete(path); if (current === path) current = null; },
    rename(from, to) { if (states.has(from)) { states.set(to, states.get(from)); states.delete(from); } if (snaps.has(from)) { snaps.set(to, snaps.get(from)); snaps.delete(from); } if (current === from) current = to; },
    getText: () => view.state.doc.toString(),
    setText(text) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }); },
    getSelection() { const r = view.state.selection.main; return { from: r.from, to: r.to, text: view.state.sliceDoc(r.from, r.to) }; },
    getCursor() { const pos = view.state.selection.main.head, ln = view.state.doc.lineAt(pos); return { pos, line: ln.number, column: pos - ln.from }; },
    replaceRange(from, to, text, select) { view.dispatch({ changes: { from, to, insert: text }, selection: select ? EditorSelection.range(from, from + text.length) : EditorSelection.cursor(from + text.length), scrollIntoView: true, userEvent: 'input' }); view.focus(); },
    insert(text) { const r = view.state.selection.main; api.replaceRange(r.from, r.to, text); },
    insertSnippet(template) { const r = view.state.selection.main; snippet(template)(view, null, r.from, r.to); view.focus(); },
    gotoLine(line, flash = true) {
      const n = Math.max(1, Math.min(line, view.state.doc.lines)), ln = view.state.doc.line(n);
      view.dispatch({ selection: EditorSelection.cursor(ln.from), effects: [EditorView.scrollIntoView(ln.from, { y: 'center' }), ...(flash ? [flashEffect.of(ln.from)] : [])] });
      view.focus();
      if (flash) setTimeout(() => { try { view.dispatch({ effects: flashEffect.of(null) }); } catch {} }, 1200);
    },
    setPos(pos) { view.dispatch({ selection: EditorSelection.cursor(pos), effects: EditorView.scrollIntoView(pos, { y: 'center' }) }); view.focus(); },
    focus: () => view.focus(),
    setDiagnostics(list) {
      const doc = view.state.doc;
      const diags = list.filter(p => p.line && p.line <= doc.lines).map(p => { const ln = doc.line(p.line); return { from: ln.from + (ln.text.length - ln.text.trimStart().length), to: ln.to, severity: p.severity, message: p.message, source: p.source, renderMessage: p.renderMessage }; });
      view.dispatch(setDiagnostics(view.state, diags));
    },
    addCompletionSource(fn) { sources.add(fn); return () => sources.delete(fn); },
    addExtension(ext, owner) {
      moduleExts = [...moduleExts, ext]; if (owner) owners.set(ext, owner);
      view.dispatch({ effects: moduleComp.reconfigure(moduleExts) }); refreshPanes();
      return () => { moduleExts = moduleExts.filter(e => e !== ext); owners.delete(ext); view.dispatch({ effects: moduleComp.reconfigure(moduleExts) }); refreshPanes(); };
    },
    // a second pane (split screen). onChange(path, text) is called for edits in a file the main editor does not show
    // (the main editor's own edits and a shared file go through the usual path).
    createPane(parentEl, { onChange: paneChange, onFocus, onCursor: paneCursor } = {}) {
      const pane = {
        path: null, code: false, view: null,
        onUpdate(u) {
          if (u.selectionSet && paneCursor) paneCursor(pane);
          if (!u.docChanged || u.transactions.every(tr => tr.annotation(syncAnn))) return;
          if (pane.path === current) return;            // shared with the main editor: it saves
          paneChange && paneChange(pane.path, u.state.doc.toString());
        },
        open(path, text) {
          pane.path = path;
          const doc = path === current ? view.state.doc.toString() : text;
          pane.view.setState(EditorState.create({ doc, extensions: base(path, pane) }));
          pane.view.dispatch({ effects: [moduleComp.reconfigure(paneExts(pane)), roComp.reconfigure(roExt()), lockComp.reconfigure(lockExt(pane))] });
        },
        // the main editor now shows this pane's file: take its text so both start the same
        adopt() { const t = view.state.doc.toString(); if (pane.view.state.doc.toString() !== t) pane.view.dispatch({ changes: { from: 0, to: pane.view.state.doc.length, insert: t }, annotations: [syncAnn.of(true), Transaction.addToHistory.of(false)] }); },
        // another part of the app changed this file (not through either editor)
        fileChanged(path, text) { if (pane.path === path && path !== current && pane.view.state.doc.toString() !== text) pane.view.dispatch({ changes: { from: 0, to: pane.view.state.doc.length, insert: text }, annotations: [syncAnn.of(true)] }); },
        setCode(on) { pane.code = !!on; pane.view.dispatch({ effects: moduleComp.reconfigure(paneExts(pane)) }); },
        // locked (the default): read only. Changes made in the main editor still come in (they carry syncAnn).
        locked: true,
        setLocked(on) { pane.locked = !!on; pane.view.dispatch({ effects: lockComp.reconfigure(lockExt(pane)) }); pane.view.dom.classList.toggle('cm-ro', pane.locked); },
        destroy() { panes.delete(pane); if (activePane === pane) setActive(null); if (!panes.size) view.dom.parentElement?.classList.remove('cm-active-pane'); pane.view.destroy(); },
        gotoLine(n, sel) {
          const d = pane.view.state.doc, ln = d.line(Math.max(1, Math.min(n, d.lines)));
          pane.view.dispatch({ selection: sel || { anchor: ln.from }, scrollIntoView: true });
        },
      };
      pane.view = new EditorView({ parent: parentEl, state: EditorState.create({ doc: '', extensions: base('x.tex', pane) }),
        dispatchTransactions: (trs, v) => { v.update(trs); if (pane.path === current) copyTo(view, trs); } });
      pane.view.contentDOM.addEventListener('focus', () => { setActive(pane); onFocus && onFocus(pane); });
      pane.view.dom.addEventListener('pointerdown', () => setActive(pane), true);
      new ResizeObserver(() => pane.view.requestMeasure()).observe(parentEl);
      panes.add(pane);
      view.dom.parentElement?.classList.toggle('cm-active-pane', !activePane);
      return pane;
    },
    // where the section line gets its headings ({ headings(path, text), menu(anchor, heads, cur, jump) }); refresh after other files change
    setSections(src) { secSrc = src; secVer++; refreshSecs(); },
    refreshSections() { secVer++; refreshSecs(); },
    get panes() { return [...panes]; },
    get activePane() { return activePane && panes.has(activePane) ? activePane : null; },
    get activeView() { return this.activePane ? this.activePane.view : view; },
    get activePath() { return this.activePane ? this.activePane.path : current; },
    onActive(f) { activeCbs.add(f); return () => activeCbs.delete(f); },
    addKeymap(bindings) { return api.addExtension(Prec.high(keymap.of(bindings))); },
    setReadOnly(on) { ro = !!on; view.dispatch({ effects: roComp.reconfigure(roExt()) }); view.dom.classList.toggle('cm-ro', ro); for (const p of panes) p.view.dispatch({ effects: roComp.reconfigure(roExt()) }); },
    get readOnly() { return ro; },
    setWrap(on) { view.dispatch({ effects: wrapComp.reconfigure(on ? EditorView.lineWrapping : []) }); },
    toggleComment: () => toggleComment(view),
    openSearch: () => openSearchPanel(view),
  };
  return api;
}
