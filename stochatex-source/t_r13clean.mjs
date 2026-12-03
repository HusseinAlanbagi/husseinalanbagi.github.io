// Round 13 item 6: "Clean the code", equations included. A messy paper is cleaned; the PDF must stay the same
// (page count and text), protected parts byte for byte, one Ctrl+Z restores everything, a second run finds nothing.
import { open } from './t_app.mjs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
const { b, p, errs, waitCompiled } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1000);
const VERB = '\\begin{verbatim}\n  keep   {}   this \\\\ x_{t}  \n\\end{verbatim}';
const IFF = '\\iffalse\n  x_{t}   = 1 {}   \n\\fi';
const OUT = '\\iffalse % stochatex: commented out\n\\begin{align}\n  a_{t}&=b  \\\\ c&=d\n\\end{align}\n\\fi % stochatex: end of commented out';
const doc = String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{amsmath}
\newcommand{\unused}{x}
\begin{document}
Some  text with   double spaces and an empty \textbf{} here.
\section{Model}
Households maximise utility, see \eqref{eq:euler} and \eqref{eq:k}.



\begin{itemize} \item first \item second
	\item tabbed
\end{itemize}
Text before \begin{equation}
 c_{t}^{-\sigma}={\beta}\mathbb{E}_{t}\left[c_{t+1}^{-\sigma}R_{t}\right] \label{eq:euler}
\end{equation}
\begin{align}
y_{t}&=c_{t}+i_{t} \\ k_{t+1} &= (1-\delta)k_{t}+i_{t}\label{eq:k}\\
\left(a\right)&=b^{} \nonumber
\end{align}
` + VERB + '\n' + IFF + '\n' + OUT + String.raw`
% a comment   with  x_{t} = {y}
Inline $a_{t}+{b}$ and more text.
\subsection{Next}
Last  words.
\end{document}
`;
await p.evaluate((d) => window.texbench.app.project.write('main.tex', d, { open: true }), doc);
await p.evaluate(() => window.texbench.app.editor.view.dispatch({ selection: { anchor: 0 } }));
await sleep(800);
const src = () => p.evaluate(() => window.texbench.app.editor.view.state.doc.toString());
const compile = async () => { await p.evaluate(() => document.getElementById('compileBtn').click()); await sleep(500); return waitCompiled(); };
const pdfText = async () => {
  const b64 = await p.evaluate(() => { const u = new Uint8Array(window.texbench.app.lastResult.pdf); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); });
  const d = await pdfjs.getDocument({ data: new Uint8Array(Buffer.from(b64, 'base64')) }).promise; let t = '';
  for (let i = 1; i <= d.numPages; i++) t += (await (await d.getPage(i)).getTextContent()).items.map(x => x.str).join(' ') + '\n';
  return { pages: d.numPages, text: t.replace(/\s+/g, ' ').trim() };
};
let st = await compile(); ok(/Compiled/.test(st), 'the messy paper compiles: ' + st);
const pdf0 = await pdfText();

const s0 = await src();
// the dialog (Ctrl+Alt+L)
await p.evaluate(() => window.texbench.app.editor.view.focus());
await p.keyboard.down('Control'); await p.keyboard.down('Alt'); await p.keyboard.press('l'); await p.keyboard.up('Alt'); await p.keyboard.up('Control'); await sleep(800);
ok(await p.$('.cc-modal') !== null, 'Ctrl+Alt+L opens Clean the code');
const sum = await p.$eval('.cc-sum', e => e.textContent); console.log('    ' + sum);
const nh = await p.$$eval('.cc-hunk', e => e.length); ok(nh >= 5, 'it lists the changes: ' + nh);
const notes = await p.$eval('.cc-notes', e => e.textContent); ok(/\\unused is defined but never used/.test(notes), 'unused macros are reported (not changed)');
const counts = await p.$$eval('.cc-n', els => Object.fromEntries(els.filter(e => e.textContent.trim()).map(e => [e.dataset.rule, +e.textContent])));
console.log('    counts:', JSON.stringify(counts));
for (const k of ['tabs', 'blank', 'envLines', 'items', 'indent', 'spaces', 'emptyText', 'eqBraces', 'eqSpacing', 'alignRows', 'alignAmp', 'eqLabel', 'packages']) ok(counts[k] > 0, `rule ${k} found something`);
ok(!counts.dots && !counts.quotes && !counts.dollars, 'rules that change the PDF are off by default');
// Clean all
await p.evaluate(() => [...document.querySelectorAll('.modal-foot button')].find(x => x.textContent === 'Clean all').click()); await sleep(800);
const s1 = await src(); console.log(s1);
ok(s1.includes(VERB) && s1.includes(IFF) && s1.includes(OUT), 'verbatim, \\iffalse and commented-out parts are byte for byte the same');
ok(s1.includes('% a comment   with  x_{t} = {y}'), 'the text of a % comment is untouched');
ok((s1.match(/\\usepackage\{amsmath\}/g) || []).length === 1, 'the second \\usepackage{amsmath} is gone');
ok(/\\begin\{equation\}\\label\{eq:euler\}\n  c_t\^\{-\\sigma\} = /.test(s1), 'equation: label after \\begin, braces and spacing cleaned');
ok(/  y_t +&= c_t \+ i_t \\\\\n  k_\{t\+1\} +&= \(1 - \\delta\)k_t \+ i_t \\label\{eq:k\} \\\\\n  \\left\(a\\right\) &= b \\nonumber/.test(s1) && new Set(s1.split('\n').filter(l => /^  .*&=/.test(l) && !/a_\{t\}/.test(l)).map(l => l.indexOf('&'))).size === 1, 'align: one row per line, & lined up in one column, label at the end of its row');
ok(/\\begin\{itemize\}\n  \\item first\n  \\item second\n  \\item tabbed\n\\end\{itemize\}/.test(s1), 'itemize: each \\item on its own line, indented');
ok(/Some text with double spaces and an empty here\.\n/.test(s1), 'double spaces, empty \\textbf{} and trailing spaces');
ok(/Inline \$a_t\+b\$/.test(s1), 'inline maths cleaned too');
ok(/\n\n\\subsection\{Next\}/.test(s1) && !/\n\n\n/.test(s1), 'a blank line before headings, no runs of blank lines');
await sleep(500); st = await waitCompiled(); ok(/Compiled/.test(st), 'it compiles after cleaning (the check compile): ' + st);
const pdf1 = await pdfText();
ok(pdf1.pages === pdf0.pages, `the PDF has the same number of pages (${pdf0.pages} → ${pdf1.pages})`);
ok(pdf1.text === pdf0.text, 'the PDF text is the same' + (pdf1.text === pdf0.text ? '' : `\n${pdf0.text}\n${pdf1.text}`));
const warn = await p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '));
ok(!/no longer compiles|pages and now/.test(warn), 'no warning from the check: ' + warn.slice(0, 160));
// a second run finds nothing
await p.evaluate(() => window.texbench.app.editor.view.focus());
await p.evaluate(() => window.texbench.app.ui.runCommand('code.clean')); await sleep(600);
ok(/Nothing to clean/.test(await p.$eval('.cc-sum', e => e.textContent)), 'running it again finds nothing to change');
await p.keyboard.press('Escape'); await sleep(300);
// one Ctrl+Z restores everything
await p.evaluate(() => window.texbench.app.editor.view.focus());
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(400);
ok((await src()) === s0, 'one Ctrl+Z gives back the exact original');
// Apply selected: untick the first change, it stays as it was
await p.evaluate(() => window.texbench.app.ui.runCommand('code.clean')); await sleep(600);
const firstHead = await p.$eval('.cc-hunk .cc-head', e => e.textContent);
await p.evaluate(() => document.querySelector('.cc-hunk input').click()); await sleep(100);
await p.evaluate(() => [...document.querySelectorAll('.modal-foot button')].find(x => x.textContent === 'Apply selected').click()); await sleep(600);
const s2 = await src(); console.log('    unticked:', firstHead);
ok(s2.includes('\\usepackage{amsmath}\n\\usepackage{graphicx}\n\\usepackage{amsmath}') && s2.includes('\\begin{equation}\\label{eq:euler}'), 'Apply selected leaves the unticked change out and applies the rest');
await p.evaluate(() => window.texbench.app.editor.view.focus());
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(400);
ok((await src()) === s0, 'and Ctrl+Z undoes that too');
// section scope: only the lines of this section
await p.evaluate(() => { const v = window.texbench.app.editor.view; v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf("Last  words") } }); v.focus(); });
await p.evaluate(() => window.texbench.app.ui.runCommand('code.clean')); await sleep(500);
await p.select('.cc-opts select', 'section'); await sleep(400);
console.log('    section:', await p.$eval('.cc-sum', e => e.textContent));
const heads = await p.$$eval('.cc-hunk .cc-head', els => els.map(e => +e.textContent.match(/line (\d+)/)[1]));
const subAt = s0.split('\n').findIndex(l => l.startsWith('\\subsection')) + 1;
ok(heads.length >= 1 && heads.every(n => n >= subAt - 1), 'This section only lists changes in the section: lines ' + heads.join(','));
await p.keyboard.press('Escape'); await sleep(300);

// an equation edited visually is written cleanly on Done; an untouched one is left exactly as it is
await p.evaluate((d) => window.texbench.app.project.write('main.tex', d, { open: true }), String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
\begin{align}
y_{t}&=c_{t} \\ k_{t}&=x_{t}
\end{align}
\begin{equation}
  z_{t}={w}
\end{equation}
\end{document}
`);
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) !== 'true') await p.click('.vz-switch');
await sleep(1500);
let e1 = (await p.$$('.vz-dmath'))[0]; await e1.click(); await p.waitForSelector('.vz-edit math-field', { timeout: 8000 }); await sleep(400);
await p.keyboard.press('Escape'); await sleep(500);
ok((await src()).includes('y_{t}&=c_{t} \\\\ k_{t}&=x_{t}'), 'an equation opened and closed without a change keeps its source exactly');
e1 = (await p.$$('.vz-dmath'))[1]; await e1.click(); await p.waitForSelector('.vz-edit math-field', { timeout: 8000 }); await sleep(400);
await p.evaluate(() => { const mf = document.querySelector('.vz-edit math-field'); mf.focus(); mf.position = mf.lastOffset; });
await p.keyboard.type('+1', { delay: 50 }); await sleep(400);
await p.evaluate(() => [...document.querySelectorAll('.vz-edit button')].find(x => /^Done/.test(x.title)).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))); await sleep(600);
const s3 = await src(); console.log(s3.slice(s3.indexOf('\\begin{equation}'), s3.indexOf('\\end{equation}') + 14));
ok(/\\begin\{equation\}\n  z_t = w \+ 1\n\\end\{equation\}/.test(s3), 'an edited equation is written cleanly on Done');
console.log(errs.filter(e => !/404/.test(e)).slice(0, 5)); await b.close();
process.exit(fails ? 1 : 0);
