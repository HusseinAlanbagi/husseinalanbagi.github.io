// Clean the code (round 13, item 6): tidies the LaTeX of the selection, the section, the file or the whole project,
// equations included. The changes are shown first (grouped by rule, each change with a tick); one Ctrl+Z undoes them
// in the open file. Rules that are on by default never change the PDF; after applying, a compile checks that the
// page count is the same. See lib/code-clean.js for the rules.
import { RULES, GROUPS, DEFAULTS, cleanCode, lineDiff, applyHunks, report } from './lib/code-clean.js';

export default {
  id: 'code-clean',
  name: 'Clean the code',
  description: 'Tidies the LaTeX source, equations included: spaces, blank lines, indentation, \\begin/\\end on their own lines, braces that do nothing, spacing and lined-up & in equations, packages loaded twice. Shows the changes first; the PDF stays the same.',
  category: 'Writing',
  activate(ctx) {
    const h = ctx.h;
    const ruleOn = () => ({ ...DEFAULTS, ...(ctx.settings.get('rules', {}) || {}) });
    const indent = () => ctx.settings.get('indent', 2);
    const autoSize = () => { try { return JSON.parse(localStorage.getItem('olve-autosize') || 'false') === true; } catch { return false; } };
    const texFiles = () => ctx.project.files().filter(p => /\.(tex|ltx)$/i.test(p) && ctx.project.isText(p));
    const textOf = (p) => p === ctx.editor.path ? ctx.editor.view.state.doc.toString() : ctx.project.read(p);
    const clean = (text, rules = ruleOn()) => cleanCode(text, { rules, indent: indent(), autoSize: autoSize(), tidy: ctx.packages?.tidy });
    const pagesOf = (r) => { try { const b = r?.pdf; if (!b) return null; const s = new TextDecoder('latin1').decode(b instanceof Uint8Array ? b : new Uint8Array(b)); return (s.match(/\/Type\s*\/Page(?![s\w])/g) || []).length; } catch { return null; } };

    // the lines of the scope in the open file: [first, last] (0-based), or null for the whole file
    function scopeLines(scope) {
      const v = ctx.editor.view, st = v.state, sel = st.selection.main;
      if (scope === 'selection' && !sel.empty) return [st.doc.lineAt(sel.from).number - 1, st.doc.lineAt(sel.to).number - 1];
      if (scope === 'section') {
        const lines = st.doc.toString().split('\n'), at = st.doc.lineAt(sel.head).number - 1;
        const isHead = (l) => /^\s*\\(part|chapter|section|subsection|subsubsection)\*?\s*[[{]/.test(l);
        let a = at; while (a > 0 && !isHead(lines[a])) a--;
        let b = at + 1; while (b < lines.length && !isHead(lines[b]) && !/^\s*\\end\{document\}/.test(lines[b])) b++;
        return [a, b - 1];
      }
      return null;
    }

    function open(initialScope) {
      const v = ctx.editor.view;
      if (v.state.readOnly) return ctx.ui.toast('This tab is read-only: nothing can be cleaned here.', 'warn');
      const hasSel = !v.state.selection.main.empty, isTex = /\.(tex|ltx)$/i.test(ctx.editor.path || '');
      let scope = initialScope || (hasSel ? 'selection' : isTex ? 'file' : 'project');
      let rules = ruleOn();
      const off = new Set();      // hunks unticked: "file#index"
      let plan = [];              // [{ file, before, after, hunks, counts }]
      const body = h('div', { class: 'cc' });
      const summary = h('div', { class: 'cc-sum' });
      const list = h('div', { class: 'cc-list' });
      const notesEl = h('div', { class: 'cc-notes' });
      const scopeSel = h('select', { onChange: (e) => { scope = e.target.value; off.clear(); compute(); } },
        ...[['selection', 'The selection', !hasSel], ['section', 'This section', !isTex], ['file', 'This file', !isTex], ['project', 'Every .tex file of the project', false]]
          .map(([val, label, dis]) => h('option', { value: val, selected: val === scope, disabled: dis }, label)));
      const indSel = h('select', { onChange: (e) => { ctx.settings.set('indent', +e.target.value); compute(); } }, ...[2, 4].map(n => h('option', { value: n, selected: indent() === n }, `${n} spaces`)));
      const chk = (checked, label, title, fn) => { const c = h('input', { type: 'checkbox', checked, onChange: (e) => fn(e.target.checked) }); return h('label', { class: 'cc-chk', title }, c, ' ', label); };
      const rulesEl = h('div', { class: 'cc-rules' }, ...GROUPS.map(g => h('div', { class: 'cc-group' }, h('b', {}, g),
        ...RULES.filter(r => r.group === g).map(r => h('span', { class: 'cc-rule' + (r.on ? '' : ' cc-sugg') }, chk(!!rules[r.id], r.name + (r.on ? '' : ' (changes the PDF)'), r.desc, (val) => { rules[r.id] = val; const saved = { ...(ctx.settings.get('rules', {}) || {}) }; if (val === DEFAULTS[r.id]) delete saved[r.id]; else saved[r.id] = val; ctx.settings.set('rules', saved); off.clear(); compute(); }), h('span', { class: 'cc-n', 'data-rule': r.id }))))));
      const opts = h('div', { class: 'cc-opts' },
        h('label', {}, 'Clean ', scopeSel), h('label', {}, 'Indent with ', indSel),
        chk(ctx.settings.get('eqOnDone', true), 'Clean an equation when I finish editing it', 'The visual equation editor writes the equation with these rules when you press Done', (val) => ctx.settings.set('eqOnDone', val)),
        chk(ctx.settings.get('onSave', false), 'Clean the file when I save (Ctrl+S)', 'Only the rules that never change the PDF', (val) => ctx.settings.set('onSave', val)),
        chk(ctx.settings.get('verify', true), 'Compile afterwards and check the PDF', 'The page count must stay the same; you are told if it does not', (val) => ctx.settings.set('verify', val)));
      // the rules fold away (remembered), so the changes get the room on a small window
      const rulesSum = h('summary', {});
      const rulesBox = h('details', { class: 'cc-rules-box', open: ctx.settings.get('rulesOpen', false), onToggle: (e) => ctx.settings.set('rulesOpen', e.target.open) }, rulesSum, rulesEl);
      body.append(opts, rulesBox, summary, list, notesEl);

      function compute() {
        const files = scope === 'project' ? texFiles() : [ctx.editor.path];
        const lim = scope === 'selection' || scope === 'section' ? scopeLines(scope) : null;
        plan = files.map(file => {
          const before = textOf(file); if (typeof before !== 'string') return null;
          const r = clean(before, rules);
          let hunks = lineDiff(before, r.text);
          if (lim) hunks = hunks.filter(x => x.a1 > lim[0] && x.a0 <= lim[1] || (x.a0 === x.a1 && x.a0 >= lim[0] && x.a0 <= lim[1] + 1));
          return { file, before, after: r.text, hunks, counts: r.counts };
        }).filter(p => p && p.hunks.length);
        const counts = {}; for (const p of plan) for (const [k, n] of Object.entries(p.counts)) counts[k] = (counts[k] || 0) + n;
        rulesEl.querySelectorAll('.cc-n').forEach(el => { const n = counts[el.dataset.rule]; el.textContent = n ? ` ${n}` : ''; });
        const nh = plan.reduce((a, p) => a + p.hunks.length, 0);
        const nOn = RULES.filter(r => rules[r.id]).length;
        rulesSum.textContent = `Rules: ${nOn} of ${RULES.length} on — ` + (Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `${RULES.find(r => r.id === k)?.name || k} ${n}`).join(', ') || 'nothing found');
        summary.textContent = nh ? `${nh} change${nh === 1 ? '' : 's'} in ${plan.length} file${plan.length === 1 ? '' : 's'}. Untick any you do not want.` : 'Nothing to clean: the code is already tidy.';
        list.replaceChildren(...plan.flatMap(p => p.hunks.map((x, i) => {
          const key = p.file + '#' + i, a = p.before.split('\n').slice(x.a0, x.a1), b = p.after.split('\n').slice(x.b0, x.b1);
          // long lines wrap; spaces show as · and spaces at a line's end are marked, so a change you cannot see is visible
          const line = (l, cls) => { const m = /[ \t]+$/.exec(l), body = m ? l.slice(0, m.index) : l; return h('div', { class: cls }, (cls === 'cc-del' ? '− ' : '+ ') + (body.replace(/ /g, '·') || (m ? '' : ' ')), m ? h('span', { class: 'cc-ws', title: 'spaces at the end of the line' }, m[0].replace(/ /g, '·').replace(/\t/g, '→')) : null); };
          const cap = (ls, cls) => [...ls.slice(0, 12).map(l => line(l, cls)), ls.length > 12 ? h('div', { class: 'cc-more' }, `… ${ls.length - 12} more lines`) : null];
          return h('div', { class: 'cc-hunk' + (off.has(key) ? ' cc-off' : '') },
            h('label', { class: 'cc-head' }, h('input', { type: 'checkbox', checked: !off.has(key), onChange: (e) => { if (e.target.checked) off.delete(key); else off.add(key); e.target.closest('.cc-hunk').classList.toggle('cc-off', !e.target.checked); } }),
              ` ${p.file}, line ${x.a0 + 1}`),
            h('div', { class: 'cc-diff' }, ...cap(a, 'cc-del'), ...cap(b, 'cc-add')));
        })));
        const notes = report(texFiles().map(f => ({ path: f, text: textOf(f) })));
        notesEl.replaceChildren(...(notes.length ? [h('b', {}, 'Reported only (not changed)'), ...notes.slice(0, 30).map(n => h('div', { class: 'cc-note' }, h('a', { href: '#', onClick: (e) => { e.preventDefault(); m.close(); ctx.goto(n.file, n.line); } }, `${n.file}:${n.line}`), ' ', n.message))] : []));
      }
      const m = ctx.ui.modal({ title: 'Clean the code', body, wide: 'full', buttons: [
        { label: 'Cancel' },
        { label: 'Apply selected', onClick: (mm) => { mm.close(); apply(true); } },
        { label: 'Clean all', primary: true, onClick: (mm) => { mm.close(); apply(false); } }] });
      m.el.classList.add('cc-modal');
      compute();

      async function apply(onlyTicked) {
        const before = { pages: pagesOf(ctx.compile.last()), ok: !!ctx.compile.last()?.success };
        const undo = []; let n = 0, files = 0;
        for (const p of plan) {
          const next = applyHunks(p.before, p.after, p.hunks, (i) => !onlyTicked || !off.has(p.file + '#' + i));
          if (next === p.before) continue;
          n += p.hunks.filter((x, i) => !onlyTicked || !off.has(p.file + '#' + i)).length; files++;
          if (p.file === ctx.editor.path) {
            const cur = ctx.editor.view.state.doc.toString();
            let a = 0; while (a < cur.length && a < next.length && cur[a] === next[a]) a++;
            let b = 0; while (b < cur.length - a && b < next.length - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++;
            ctx.editor.view.dispatch({ changes: { from: a, to: cur.length - b, insert: next.slice(a, next.length - b) }, userEvent: 'input.clean' });
          } else { undo.push([p.file, p.before]); ctx.project.write(p.file, next); }
        }
        if (!n) return ctx.ui.toast('Nothing was changed.');
        const msg = `Cleaned: ${n} change${n === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}.`;
        if (undo.length) ctx.ui.toast(h('span', {}, msg + ' Ctrl+Z undoes the open file; Undo puts the other files back. ', h('button', { class: 'ghost', onClick: (e) => { undo.forEach(([f, t]) => ctx.project.write(f, t)); e.currentTarget.closest('.toast')?.remove(); } }, 'Undo')), '', 12000);
        else ctx.ui.toast(msg + ' Ctrl+Z undoes it.', '', 6000);
        if (ctx.settings.get('verify', true)) {
          await ctx.compile.run();
          const after = ctx.compile.last(), pages = pagesOf(after);
          if (before.ok && !after?.success) ctx.ui.toast('After cleaning, the paper no longer compiles. Ctrl+Z undoes the clean-up; please tell us what it changed.', 'err', 12000);
          else if (before.pages != null && pages != null && pages !== before.pages) ctx.ui.toast(`The PDF had ${before.pages} pages and now has ${pages}. One of the rules that change the PDF (or a bug) did it; Ctrl+Z undoes the clean-up.`, 'warn', 12000);
        }
      }
    }

    ctx.ui.addCommand({ id: 'code.clean', name: 'Clean the code… (tidy the LaTeX, equations included)', run: () => open() });
    ctx.ui.addCommand({ id: 'code.cleanProject', name: 'Clean the code of the whole project…', run: () => open('project') });
    ctx.editor.addKeymap([{ key: 'Mod-Alt-l', run: () => { open(); return true; } }]);
    const btn = h('button', { class: 'ghost icon-only', title: 'Clean the code: tidy the LaTeX, equations included (Ctrl+Alt+L)', 'aria-label': 'Clean the code', onClick: () => open() }, broom());
    ctx.ui.addEditorButton(btn);
    // clean on save (only the rules that never change the PDF), when switched on
    const onKey = (e) => {
      if (!ctx.settings.get('onSave', false) || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's' || e.shiftKey || e.altKey) return;
      const v = ctx.editor.view; if (v.state.readOnly || !/\.(tex|ltx)$/i.test(ctx.editor.path || '')) return;
      const cur = v.state.doc.toString(), safe = Object.fromEntries(RULES.map(r => [r.id, r.on && !!ruleOn()[r.id]]));
      const next = clean(cur, safe).text; if (next === cur) return;
      let a = 0; while (a < cur.length && a < next.length && cur[a] === next[a]) a++;
      let b = 0; while (b < cur.length - a && b < next.length - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++;
      v.dispatch({ changes: { from: a, to: cur.length - b, insert: next.slice(a, next.length - b) }, userEvent: 'input.clean' });
    };
    document.addEventListener('keydown', onKey, true); ctx.onDispose(() => document.removeEventListener('keydown', onKey, true));
    const style = document.createElement('style'); style.textContent = CSS; document.head.append(style); ctx.onDispose(() => style.remove());
    function broom() {
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', 16); s.setAttribute('height', 16); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
      s.innerHTML = '<path d="M19 3l-7.5 7.5"/><path d="M9.5 10.5l4 4-1.5 6.5H5l-1-3 2-4z"/><path d="M8 21l1-4M11 21l1-3"/>';
      return s;
    }
  },
};

const CSS = `
.cc-modal .modal-body { display: block !important; padding: 14px 18px !important; }
.cc-opts { display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: center; margin-bottom: 10px; font-size: 13px; }
.cc-rules { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 8px 18px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); font-size: 12.5px; }
.cc-group { display: flex; flex-direction: column; gap: 3px; }
.cc-group b { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
.cc-rule.cc-sugg { color: var(--muted); }
.cc-n { color: var(--accent, #0b6e63); font-weight: 600; }
.cc-chk { cursor: pointer; }
.cc-sum { margin: 12px 0 6px; font-weight: 600; font-size: 13px; }
.cc-hunk { border: 1px solid var(--line); border-radius: 6px; margin: 6px 0; overflow: hidden; }
.cc-hunk.cc-off .cc-diff { opacity: .35; }
.cc-head { display: block; padding: 4px 8px; background: var(--panel); font-size: 12px; cursor: pointer; }
.cc-modal .modal-body, .cc, .cc-list, .cc-hunk { min-width: 0; }
.cc-diff { font: 12px/1.45 var(--mono, monospace); white-space: pre-wrap; word-break: break-all; }
.cc-rules-box > summary { cursor: pointer; font-size: 13px; padding: 4px 0 8px; color: var(--muted); }
.cc-rules-box[open] > summary { color: inherit; }
.cc-ws { background: rgb(220 60 60 / 22%); border-radius: 2px; }
.cc-del { background: rgb(220 60 60 / 9%); color: #8a1c1c; padding: 0 8px; }
.cc-add { background: rgb(30 150 90 / 10%); color: #0f5c35; padding: 0 8px; }
[data-theme=dark] .cc-del { color: #f2a7a7; } [data-theme=dark] .cc-add { color: #9fe0b8; }
.cc-more { padding: 0 8px; color: var(--muted); font-style: italic; }
.cc-notes { margin-top: 12px; font-size: 12.5px; } .cc-note { color: var(--muted); }
`;
