// Round 13 item 3: commenting out, tested thoroughly with real compiles (the PDF must still build and leave the
// part out). Every scope, where the cursor is, paper structures, results (Bring it back byte for byte, Ctrl+Z / Ctrl+Y,
// reference warnings, the model check, the list of all parts), partial compiles, read-only.
import { open } from './t_app.mjs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
const { b, p, errs, waitCompiled } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1000);
await p.evaluate(() => { localStorage.setItem('tb:m:code-clean:eqOnDone', 'false'); });

const PAPER = String.raw`\documentclass{article}
\usepackage{amsmath,amsthm}
\usepackage{comment}
\newtheorem{theorem}{Theorem}
\newif\ifdraft
\begin{document}
\section{Intro}
AAA intro paragraph one, see \eqref{eq:euler} and Section \ref{sec:model}.

BBB intro paragraph two.
\subsection{Motivation}
CCC motivation text.
\section{Model}\label{sec:model}
DDD model text.
\begin{equation}\label{eq:euler}
  c_t = \beta c_{t+1}
\end{equation}
\begin{align}
  y_t &= c_t + i_t \\
  k_t &= i_t
\end{align}
\begin{itemize}
  \item EEE outer
  \begin{enumerate}
    \item FFF inner
  \end{enumerate}
\end{itemize}
\begin{table}[h]
  \centering
  \begin{tabular}{cc}
    GGG & 1 \\
  \end{tabular}
  \caption{HHH table}
\end{table}
\begin{figure}[h]
  \centering
  \fbox{III figure}
  \caption{JJJ figure}
\end{figure}
\begin{theorem}
  KKK theorem text.
\end{theorem}
% a comment with \begin{itemize} in it
\section*{Starred}
LLL starred section.
\paragraph{Para} MMM paragraph heading.
\begin{comment}
NNN comment env
\end{comment}
\iffalse
OOO user iffalse \ifdraft nested \fi
\fi
\section{Results}
PPP results.
\input{chapter}
\appendix
\section{Proofs}
QQQ appendix.
\begin{thebibliography}{9}
\bibitem{a} RRR reference.
\end{thebibliography}
\end{document}
`;
const CHAPTER = 'SSS chapter text.\n\n\\section{From the chapter}\nTTT chapter section, see \\eqref{eq:euler}.\n';
const setDoc = async (d = PAPER) => {
  await p.evaluate((d, c) => { const a = window.texbench.app; a.project.write('chapter.tex', c); a.project.write('main.tex', d, { open: true }); }, d, CHAPTER); await sleep(300);
};
const src = () => p.evaluate(() => window.texbench.app.editor.view.state.doc.toString());
const at = (needle, off = 0) => p.evaluate((n, o) => { const v = window.texbench.app.editor.view; const i = v.state.doc.toString().indexOf(n); v.dispatch({ selection: { anchor: i + o } }); v.focus(); return i; }, needle, off);
const select = (a, z) => p.evaluate((a, z) => { const v = window.texbench.app.editor.view, t = v.state.doc.toString(); v.dispatch({ selection: { anchor: t.indexOf(a), head: t.indexOf(z) + z.length } }); v.focus(); }, a, z);
const run = async (id) => { await p.evaluate((id) => window.texbench.app.ui.runCommand(id), id); await sleep(300); };
const toasts = () => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '));
const clearToasts = () => p.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));
const undo = async () => { await p.evaluate(() => window.texbench.app.editor.view.focus()); await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(250); };
const redo = async () => { await p.evaluate(() => window.texbench.app.editor.view.focus()); await p.keyboard.down('Control'); await p.keyboard.press('y'); await p.keyboard.up('Control'); await sleep(250); };
const compile = async () => { await p.evaluate(() => document.getElementById('compileBtn').click()); await sleep(400); return waitCompiled(); };
const pdfText = async () => {
  const b64 = await p.evaluate(() => { const r = window.texbench.app.lastResult; if (!r?.pdf) return null; const u = new Uint8Array(r.pdf); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); });
  if (!b64) return '';
  const d = await pdfjs.getDocument({ data: new Uint8Array(Buffer.from(b64, 'base64')) }).promise; let t = '';
  for (let i = 1; i <= d.numPages; i++) t += (await (await d.getPage(i)).getTextContent()).items.map(x => x.str).join(' ') + '\n';
  return t.replace(/\s+/g, ' ');
};
const ALL = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'HHH', 'III', 'JJJ', 'KKK', 'LLL', 'MMM', 'PPP', 'SSS', 'TTT', 'QQQ', 'RRR'];
// compile; the PDF has exactly the markers in `want` (of ALL), and none of the rest
const expectPdf = async (want, what) => {
  const st = await compile(); const t = await pdfText();
  const missing = want.filter(k => !t.includes(k)), extra = ALL.filter(k => !want.includes(k) && t.includes(k));
  if (missing.length || extra.length) console.log('      pdf:', t.slice(0, 400), '\n      log:', await p.evaluate(() => (window.texbench.app.lastResult?.log || '').split('\n').filter(l => /^!/.test(l)).slice(0, 4).join(' / ')));
  ok(/Compiled/.test(st) && !missing.length && !extra.length, `${what}: compiles (${st}) and the PDF ${missing.length ? 'misses ' + missing.join(',') : ''}${extra.length ? ' still has ' + extra.join(',') : ''}${!missing.length && !extra.length ? 'leaves out exactly that part' : ''}`);
};
const without = (...ks) => ALL.filter(k => !ks.includes(k));
// a scope: comment out, check the source and the PDF, bring it back (byte for byte), Ctrl+Z / Ctrl+Y
async function scope(id, place, gone, what, opts = {}) {
  await setDoc(); const before = await src();
  if (opts.select) await select(...opts.select); else await at(...place);
  await clearToasts(); await run(id);
  const after = await src();
  const n = (after.match(/stochatex: commented out/g) || []).length;
  ok(n === 1 && after.replace(/\\iffalse % stochatex: commented out\n|\n\\fi % stochatex: end of commented out/g, '') === before, `${what}: wrapped in one pair of marker lines, nothing else changed`);
  await expectPdf(without(...gone), what);
  if (opts.after) await opts.after(after);
  await at('\\iffalse % stochatex', 3); await run('comment.back');
  ok((await src()) === before, `${what}: Bring it back restores the text byte for byte`);
  await undo(); ok((await src()) === after, `${what}: Ctrl+Z after Bring it back comments it out again`);
  await undo(); ok((await src()) === before, `${what}: a second Ctrl+Z gives the original`);
  await redo(); ok((await src()) === after, `${what}: Ctrl+Y redoes it`);
}

let st = await (async () => { await setDoc(); return compile(); })();
ok(/Compiled/.test(st), 'the paper compiles: ' + st);
const full = await pdfText(); ok(ALL.every(k => full.includes(k)) && !/NNN|OOO/.test(full), 'every part is in the PDF to begin with (the user\'s comment env and \\iffalse are not)');

// ---- every scope
await scope('comment.toEnd', ['DDD'], ['DDD', 'EEE', 'FFF', 'GGG', 'HHH', 'III', 'JJJ', 'KKK', 'LLL', 'MMM', 'PPP', 'SSS', 'TTT', 'QQQ'], 'From here to the end (keeps the references)');
await scope('comment.above', ['DDD'], ['AAA', 'BBB', 'CCC'], 'Everything above');
await scope('comment.section', ['DDD'], ['DDD', 'EEE', 'FFF', 'GGG', 'HHH', 'III', 'JJJ', 'KKK'], 'This section (from inside it)', { after: async (t) => {
  const w = await toasts(); ok(/3 references elsewhere/.test(w) && /eq:euler/.test(w) && /sec:model/.test(w), 'the reference warning counts \\eqref and \\ref into the part, from this file and from the \\input chapter, and names them: ' + w.slice(0, 160)); } });
await scope('comment.section', ['\\section{Intro}', 3], ['AAA', 'BBB', 'CCC'], 'This section (cursor on the heading line)');
await scope('comment.subsection', ['CCC'], ['CCC'], 'This subsection');
await scope('comment.paragraph', ['BBB', 5], ['BBB'], 'This paragraph (cursor mid-paragraph)');
await scope('comment.env', ['c_t = \\beta', 4], [], 'This equation (cursor inside it)', { after: async (t) => ok(/commented out\n\\begin\{equation\}\\label\{eq:euler\}[\s\S]*?\\end\{equation\}\n\\fi %/.test(t), 'the whole equation environment is wrapped') });
await scope('comment.env', ['k_t &= i_t', 3], [], 'This align (cursor in a row)', { after: async (t) => ok(/commented out\n\\begin\{align\}[\s\S]*?\\end\{align\}\n\\fi %/.test(t), 'the whole align is wrapped, not one row') });
await scope('comment.env', ['FFF'], ['FFF'], 'This list (nested enumerate: the inner list)');
await scope('comment.env', ['EEE'], ['EEE', 'FFF'], 'This list (outer itemize)');
await scope('comment.env', ['GGG'], ['GGG', 'HHH'], 'This table (cursor in a cell: the whole table, caption too)');
await scope('comment.env', ['III'], ['III', 'JJJ'], 'This figure');
await scope('comment.env', ['KKK'], ['KKK'], 'This theorem');
await scope('comment.section', ['LLL'], ['LLL', 'MMM'], '\\section* (up to the next section)');
await scope('comment.selection', null, ['BBB', 'CCC'], 'The selection', { select: ['BBB', 'CCC motivation text.'] });

// ---- where the cursor is: refusals
await setDoc(); await at('\\usepackage{comment}'); await clearToasts(); await run('comment.paragraph');
ok((await src()) === PAPER && /preamble/.test(await toasts()), 'in the preamble: refused, with a note');
await setDoc(); await at('BBB intro paragraph two.', -1); await clearToasts(); await run('comment.paragraph');
ok((await src()) === PAPER, 'on a blank line: nothing happens (' + (await toasts()).slice(0, 60) + ')');
await setDoc(); await at('\\end{document}'); await clearToasts(); await run('comment.toEnd');
ok((await src()) === PAPER, 'right before \\end{document}: nothing to comment out');
await setDoc(); await at('DDD'); await run('comment.section'); const once = await src(); await at('DDD'); await clearToasts(); await run('comment.paragraph');
ok((await src()) === once && /already commented out/.test(await toasts()), 'inside an already commented-out part: refused, and Bring it back is offered');
await p.evaluate(() => [...document.querySelectorAll('.toast button')].find(x => /Bring it back/.test(x.textContent))?.click()); await sleep(300);
ok((await src()) === PAPER, 'the Bring it back button in that note works');

// ---- paper structures
await setDoc(); await at('PPP'); await run('comment.toEnd'); let t = await src();
ok(/\\fi % stochatex: end of commented out\n\\begin\{thebibliography\}/.test(t), 'to the end stops before thebibliography (keep the reference list)');
ok(t.indexOf('\\appendix') > t.indexOf('commented out') && t.indexOf('\\appendix') < t.indexOf('end of commented out'), 'and the appendix goes with it (keep-appendix off)');
await expectPdf(without('PPP', 'SSS', 'TTT', 'QQQ'), 'to the end with \\input{chapter} inside: the chapter is left out');
await p.evaluate(() => localStorage.setItem('tb:m:visual-mode:commentKeepAppendix', 'true'));
await setDoc(); await at('PPP'); await run('comment.toEnd'); t = await src();
ok(/\\fi % stochatex: end of commented out\n\\appendix/.test(t), 'keep-appendix on: stops before \\appendix');
await expectPdf(without('PPP', 'SSS', 'TTT'), 'keep-appendix on');
await p.evaluate(() => localStorage.removeItem('tb:m:visual-mode:commentKeepAppendix'));
await setDoc(); await at('LLL'); await run('comment.toEnd');
await expectPdf(without('LLL', 'MMM', 'PPP', 'SSS', 'TTT', 'QQQ'), 'to the end across \\begin{comment} and the user\'s nested \\iffalse \\ifdraft … \\fi');
// printbibliography / \bibliography: where to the end stops (no compile: needs biber/bibtex runs)
const stops = await p.evaluate(async () => { const CO = await import('./modules/lib/comment-out.js'); const mk = (bib) => `\\begin{document}\nA text.\n\nB text.\n${bib}\n\\end{document}`; return ['\\printbibliography', '\\bibliographystyle{plain}\n\\bibliography{refs}'].map(b => { const x = mk(b); const r = CO.rangeFor(x, 'end', { from: x.indexOf('B'), to: x.indexOf('B') }, { keepBib: true }); return x.slice(r.from, r.to + 1); }); });
ok(stops.every(s => s === 'B text.\n'), 'to the end stops before \\printbibliography and \\bibliographystyle/\\bibliography: ' + JSON.stringify(stops));
// verbatim with \fi inside: refused with a reason, nothing changed
const VERB = PAPER.replace('PPP results.', 'PPP results.\n\\begin{verbatim}\n\\fi \\end{x}\n\\end{verbatim}');
await setDoc(VERB); await at('PPP'); await clearToasts(); await run('comment.section');
ok((await src()) === VERB && /verbatim block with \\if or \\fi/.test(await toasts()), 'a verbatim block with \\fi inside: refused with the reason (\\iffalse cannot skip it)');
const VERB2 = PAPER.replace('PPP results.', 'PPP results.\n\\begin{verbatim}\n\\end{itemize} % \\begin{x}\n\\end{verbatim}');
await setDoc(VERB2); await at('PPP'); await run('comment.section');
ok(/stochatex: commented out/.test(await src()), 'a verbatim block with \\end{…} inside (no \\if): commented out');
await expectPdf(without('PPP', 'SSS', 'TTT'), 'and the PDF builds without it');
// commenting out inside the \input file
await setDoc(); await p.evaluate(() => window.texbench.app.project.open?.('chapter.tex') ?? window.texbench.app.goto('chapter.tex', 3)); await sleep(500);
const inCh = await p.evaluate(() => window.texbench.app.editor.path); ok(inCh === 'chapter.tex', 'the chapter file is open');
await at('TTT'); await run('comment.section');
ok(/stochatex: commented out\n\\section\{From the chapter\}/.test(await src()), 'in a file that is \\input by the main file: the section is wrapped there');
await expectPdf(without('TTT'), 'the PDF leaves out the chapter\'s section');
// the list of all commented-out parts, in every file
await p.evaluate(() => window.texbench.app.goto('main.tex', 1)); await sleep(400);
await at('BBB'); await run('comment.paragraph');
await p.evaluate(() => window.texbench.app.ui.runCommand('comment.list')); await sleep(300);
const items = await p.evaluate(() => [...document.querySelectorAll('.menu button, .menu [role=menuitem]')].map(x => x.textContent));
ok(items.some(x => /^main\.tex:/.test(x)) && items.some(x => /^chapter\.tex:/.test(x)) && items.some(x => /comment/.test(x)), 'All commented-out parts lists the parts in main.tex and chapter.tex (and \\begin{comment}): ' + items.length);
await p.evaluate(() => [...document.querySelectorAll('.menu button, .menu [role=menuitem]')].find(x => /^chapter\.tex:/.test(x.textContent)).click()); await sleep(500);
ok(await p.evaluate(() => window.texbench.app.editor.path) === 'chapter.tex', 'and jumps to it');
await p.evaluate(() => window.texbench.app.project.write('chapter.tex', 'SSS chapter text.\n\n\\section{From the chapter}\nTTT chapter section, see \\eqref{eq:euler}.\n')); await p.evaluate(() => window.texbench.app.goto('main.tex', 1)); await sleep(400);

// ---- the model check leaves commented-out equations out
const mc = await p.evaluate(async () => { const MC = await import('./modules/model-checks.js'); const t = '\\begin{document}\n\\begin{equation} a_t = b_{t-1} \\end{equation}\n\\iffalse % stochatex: commented out\n\\begin{equation} c_t = d_t \\end{equation}\n\\fi % stochatex: end of commented out\n\\end{document}'; return MC.checkProject([{ path: 'main.tex', text: t }]).model.length; });
ok(mc === 1, 'the model check counts only the equation that is not commented out: ' + mc);

// ---- the key: Ctrl+Shift+/, ⌘⇧/ on a Mac, and keyboards where / needs Shift
for (const [name, ev] of [['Ctrl+Shift+/', { key: '?', code: 'Slash', ctrlKey: true, shiftKey: true }], ['⌘⇧/', { key: '?', code: 'Slash', metaKey: true, shiftKey: true }], ['Ctrl+Shift+7 on a German keyboard (key "/")', { key: '/', code: 'Digit7', ctrlKey: true, shiftKey: true }]]) {
  await setDoc(); await at('PPP');
  await p.evaluate((ev) => window.texbench.app.editor.view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { ...ev, bubbles: true, cancelable: true })), ev); await sleep(300);
  ok(/stochatex: commented out\nPPP/.test(await src()), `${name} comments out from here to the end`);
}

// ---- the grey bar in the visual view: its line count, and Bring it back from it
await setDoc(); await at('DDD'); await run('comment.section');
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) !== 'true') await p.click('.vz-switch');
await sleep(1500);
const bar = await p.evaluate(() => document.querySelector('.vz-cblock')?.textContent || '');
const nLines = (await src()).split('% stochatex: commented out\n')[1].split('\n\\fi % stochatex: end')[0].split('\n').length;
ok(new RegExp(`\\b${nLines} lines?\\b`).test(bar), `the grey bar shows the line count (${nLines}): ${bar.slice(0, 90)}`);
const back = await p.evaluate(() => { const b = document.querySelector('.vz-cblock-back'); if (!b) return false; b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); return true; }); await sleep(400);
ok(back && (await src()) === PAPER, 'Bring it back on the grey bar restores the text byte for byte');
await p.click('.vz-switch'); await sleep(500);

// ---- partial compiles
await setDoc(); st = await compile(); await at('DDD'); await run('compile.upToHere'); await sleep(300); st = await waitCompiled();
let pt = await pdfText();
ok(/Compiled/.test(st) && pt.includes('DDD') && !pt.includes('EEE') && !pt.includes('PPP') && pt.includes('RRR'), 'Compile only up to here: the PDF stops after the paragraph, references kept');
ok((await src()) === PAPER, 'and the source is not changed');
ok(await p.evaluate(() => /Partial|partial/.test(document.body.innerText)), 'a "Partial PDF" note is shown');
const all = await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Compile all/.test(x.textContent) && x.offsetParent); if (b) b.click(); return !!b; }); await sleep(400);
if (all) { st = await waitCompiled(); pt = await pdfText(); ok(ALL.every(k => pt.includes(k)), '"Compile all" gives the full PDF'); } else ok(false, 'a "Compile all" button');
await at('DDD'); await run('compile.thisSection'); await sleep(300); st = await waitCompiled(); pt = await pdfText();
ok(pt.includes('DDD') && pt.includes('KKK') && !pt.includes('AAA') && !pt.includes('PPP'), 'Compile only this section: only the Model section');
await at('DDD', 3); await p.keyboard.type(' x'); await sleep(200); st = await compile(); pt = await pdfText();
ok(ALL.every(k => pt.includes(k)), 'the next compile after an edit gives the full PDF again');
await p.evaluate(() => window.texbench.app.goto('chapter.tex', 1)); await sleep(400); await clearToasts(); await run('compile.upToHere');
ok(/main file/.test(await toasts()), 'from a chapter file: explains that it works in the main file: ' + (await toasts()).slice(0, 80));
await p.evaluate(() => window.texbench.app.goto('main.tex', 1)); await sleep(300);

// ---- read-only: refused with the note
await setDoc();
const ro = await p.evaluate(async () => { const v = window.texbench.app.editor.view, cm = window.texbench.app.editor.cm; if (!cm?.EditorState?.readOnly || !cm.StateEffect) return 'n/a'; v.dispatch({ effects: cm.StateEffect.appendConfig.of(cm.EditorState.readOnly.of(true)) }); return v.state.readOnly; });
if (ro === true) {
  await at('DDD'); await clearToasts(); await run('comment.section');
  ok((await src()) === PAPER && /read-only/i.test(await toasts()), 'a read-only pane: refused with the note: ' + (await toasts()).slice(0, 80));
} else console.log('    (read-only: could not lock the editor from the test: ' + ro + ')');

// ---- two panes: the second pane is read-only until unlocked; commands act on the pane clicked last
await setDoc();
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) === 'true') { await p.click('.vz-switch'); await sleep(400); }
await p.evaluate(() => window.texbench.app.editor.view.focus());
await p.keyboard.down('Control'); await p.keyboard.down('Alt'); await p.keyboard.press('Backslash'); await p.keyboard.up('Alt'); await p.keyboard.up('Control'); await sleep(800);
const panes = await p.$$('.cm-editor'); ok(panes.length >= 2, 'the split screen has a second pane');
const inPane = async (needle) => { const ed = (await p.$$('.cm-editor'))[1]; const box = await p.evaluate((ed, n) => { const v = ed.cmView?.view || null; const lines = [...ed.querySelectorAll('.cm-line')]; const l = lines.find(x => x.textContent.includes(n)); if (!l) return null; l.scrollIntoView({ block: 'center' }); const r = l.getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 }; }, ed, needle); if (!box) return false; await p.mouse.click(box.x, box.y); await sleep(200); return true; };
if (await inPane('DDD')) {
  await sleep(4200);   // the read-only note shows at most once every 4 s
  await clearToasts(); await run('comment.section');
  ok((await src()) === PAPER && /read-only/i.test(await toasts()), 'the locked second pane: Comment out is refused with the note: ' + (await toasts()).slice(0, 70));
  await p.evaluate(() => document.querySelector('.ed2-lock')?.click()); await sleep(200);
  await inPane('CCC'); await clearToasts(); await run('comment.subsection');
  const t2 = await src();
  ok(/commented out\n\\subsection\{Motivation\}\nCCC/.test(t2), 'unlocked, the same file in both panes: the subsection where the second pane\'s cursor is gets commented out (not the left pane\'s place)');
  await expectPdf(without('CCC'), 'commenting out from the second pane');
} else ok(false, 'could not click into the second pane');
await p.keyboard.down('Control'); await p.keyboard.down('Alt'); await p.keyboard.press('Backslash'); await p.keyboard.up('Alt'); await p.keyboard.up('Control'); await sleep(300);

console.log(errs.filter(e => !/404|Fetching/.test(e)).slice(0, 5)); await b.close();
process.exit(fails ? 1 : 0);
