// Round 11: active pane, number chip in LaTeX bars, status chip, section line, one table workflow, slimmer rail.
import { open } from './t_app.mjs';
const { b, p, errs, waitCompiled } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(800);
const filler = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} of text.\n`).join('\n');
await p.evaluate((filler) => {
  const A = window.texbench.app.project;
  A.write('model.tex', String.raw`\section{Model}
\subsection{Households}
` + filler + String.raw`\subsection{Firms}
Firms set prices.
\begin{equation}\label{eq:pc}
  \pi_t = \beta \pi_{t+1} + \kappa x_t
\end{equation}
` + filler);
  A.write('main.tex', String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
\section{Introduction}
Intro.
\begin{equation}\label{eq:a}
  y_t = x_t
\end{equation}
\section{Data}
Data.
\input{model}
\end{document}
`, { open: true });
}, filler);
await sleep(1000);
// 6. the rail
console.log('6 rail quick:', await p.$$eval('#railQuick button', bs => bs.map(x => x.getAttribute('aria-label').slice(0, 20))));
// 3. status chip
console.log('3 compiled:', await waitCompiled()); await sleep(600);
const chip = () => p.$eval('#stateChip', e => e.className + ' | ' + e.innerText.replace(/\s+/g, ' '));
console.log('3 chip after compile:', await chip());
await p.evaluate(() => window.texbench.app.project.write('main.tex', window.texbench.app.project.read('main.tex').replace('Intro.', 'Intro, longer.')));
await sleep(900);
console.log('3 chip after a change:', await chip());
// 4. section line: model.tex numbering via \input (Model = 3)
await p.evaluate(() => window.texbench.app.openFile ? window.texbench.app.openFile('model.tex') : window.texbench.app.project.open('model.tex'));
await sleep(900);
const sec = (sel) => p.$eval(sel, e => e.textContent).catch(() => '(none)');
console.log('4 section line top:', await sec('#ed .cm-secbtn'));
await p.evaluate(() => { const v = window.texbench.app.editor.view; const ln = v.state.doc.toString().split('\n').findIndex(l => /Firms set/.test(l)) + 1; const at = v.state.doc.line(ln).from; v.dispatch({ effects: window.texbench.app.editor.cm.EditorView.scrollIntoView(at, { y: 'start' }) }); });
await sleep(700);
console.log('4 section line after scroll:', await sec('#ed .cm-secbtn'));
await p.click('#ed .cm-secbtn'); await sleep(300);
console.log('4 menu:', await p.$$eval('.menu button', bs => bs.map(x => x.textContent.replace(/line \d+$/, '').trim())));
await p.keyboard.press('Escape');
// 2. number chip in the LaTeX bars
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) === 'true') await p.click('.vz-switch');
await sleep(800);
await p.evaluate(() => { const v = window.texbench.app.editor.view, t = v.state.doc.toString(); v.focus(); v.dispatch({ selection: { anchor: t.indexOf('\\kappa') + 2 } }); });
await sleep(900);
console.log('2 code bar open:', !!(await p.$('.vz-codebar')), 'chips:', await p.$$eval('.vz-codebar .vz-idchip', cs => cs.map(c => c.className.replace('vz-idchip', '').trim() + ':' + c.textContent)));
// 1. active pane
await p.evaluate(() => window.texbench.app.project.open ? window.texbench.app.project.open('main.tex') : 0); await sleep(600);
await p.click('#splitBtn'); await sleep(1000);
await p.evaluate(() => { const sel = document.querySelector('.ed2-file'); sel.value = 'model.tex'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
await sleep(700);
await p.click('.ed2-body .cm-content'); await sleep(300);
const st = () => p.evaluate(() => { const e = window.texbench.app.editor, pn = e.panes[0]; return { active: e.activePane ? 'pane' : 'main', paneLine: pn.view.state.doc.lineAt(pn.view.state.selection.main.head).number, panePath: pn.path, mainPath: e.path, mainLine: e.view.state.doc.lineAt(e.view.state.selection.main.head).number }; });
console.log('1 after clicking the pane:', JSON.stringify(await st()), '| marked:', await p.$$eval('.cm-active-pane', es => es.map(e => e.closest('.ed2') ? 'pane' : 'main')));
await p.evaluate(() => window.texbench.app.goto('model.tex', 30)); await sleep(500);
console.log('1 goto in pane:', JSON.stringify(await st()));
await p.evaluate(() => window.texbench.app.goto('main.tex', 6)); await sleep(500);
console.log('1 goto other file in pane:', JSON.stringify(await st()));
console.log('1 pane section line:', await sec('.ed2-body .cm-secbtn')); await p.screenshot({ path: '/tmp/r11split.png' });
await p.click('#ed .cm-content'); await sleep(300);
await p.evaluate(() => window.texbench.app.goto('main.tex', 9)); await sleep(500);
console.log('1 after clicking main, goto:', JSON.stringify(await st()));
await p.click('#splitBtn'); await sleep(500);
// 5. Insert → Table opens the size picker
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) !== 'true') await p.click('.vz-switch');
await sleep(800);
await p.evaluate(() => window.texbench.app.ui.runCommand('quick.insert')); await sleep(300);
const tb = await p.evaluateHandle(() => [...document.querySelectorAll('.menu button')].find(x => /^Table/.test(x.textContent)));
await tb.click(); await sleep(400);
console.log('5 picker open:', !!(await p.$('.vz-tabgrid')));
await p.screenshot({ path: '/tmp/r11.png' });
console.log(errs.filter(e => !/google|favicon/.test(e)));
await b.close();
