// Round 12 item 6: equation and section numbers continue across \input files in the Visual view.
import { open } from './t_app.mjs';
const { b, p, errs } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1000);
const main = String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
\section{Intro}
\begin{equation}\label{eq:a} a = 1 \end{equation}
\input{ch2}
\section{End}
As in \eqref{eq:b}.
\begin{equation}\label{eq:c} c = 3 \end{equation}
\end{document}
`;
const ch2 = String.raw`\section{Model}
\begin{equation}\label{eq:b} b = 2 \end{equation}
\begin{align}
  d &= 4 \\
  e &= 5
\end{align}
`;
await p.evaluate((m, c) => { const P = window.texbench.app.project; P.write('ch2.tex', c); P.write('main.tex', m, { open: true }); }, main, ch2);
await p.evaluate(() => { try { window.texbench.app.setMainFile?.('main.tex'); } catch {} });
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) !== 'true') await p.click('.vz-switch');
await sleep(2500);
const numbers = () => p.evaluate(() => window.texbench.visualNumbers ? window.texbench.visualNumbers() : null);
let n = await numbers();
console.log('    main:', JSON.stringify(n));
ok(n && n.eq.join(',') === '1,5' && n.sec.join(',') === '1,3', 'main.tex: equation after the \\input is (5), section End is 3');
ok(n && n.refs['eq:b'] === '2', '\\eqref to a label in ch2.tex has its number: ' + (n && n.refs['eq:b']));
await p.evaluate(() => window.texbench.app.project.open('ch2.tex')); await sleep(2000);
n = await numbers(); console.log('    ch2:', JSON.stringify(n));
ok(n && n.eq.join(',') === '2,3,4' && n.sec.join(',') === '2', 'ch2.tex: numbers continue from main.tex (2, 3, 4; section 2)');
console.log(errs.slice(0, 5)); await b.close();
process.exit(fails ? 1 : 0);
