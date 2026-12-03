// Round 13 item 7: a Wrap button on the floating bars that breaks a long equation over lines in the source,
// so it wraps on the page and in the PDF; and long align rows that fit on the page (numbers visible).
import { open } from './t_app.mjs';
const { b, p, errs, waitCompiled } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1000);
const LONG1 = String.raw`\mathcal{L} = \mathbb{E}_0 \sum_{t=0}^{\infty} \beta^t \left[ \frac{C_t^{1-\sigma}}{1-\sigma} - \chi \frac{N_t^{1+\varphi}}{1+\varphi} + \lambda_t \left( W_t N_t + R_{t-1} B_{t-1} + D_t - P_t C_t - B_t - T_t \right) + \mu_t \left( K_{t+1} - (1-\delta) K_t - I_t \right) \right]`;
const ROW = String.raw`Y_t &= A_t K_t^{\alpha} N_t^{1-\alpha} + \phi_1 \left( \frac{X_t}{Z_t} \right)^{\theta} + \phi_2 \Delta P_t + \phi_3 \Delta W_t + \phi_4 \Delta R_t + \phi_5 \Delta Q_t + \phi_6 G_t + \phi_7 T_t`;
const doc = String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
Text before, see \eqref{eq:y}.
\begin{equation}\label{eq:long}
  ${LONG1}
\end{equation}
\begin{align}
  ${ROW} \label{eq:y}\\
  C_t &= c_t
\end{align}
\begin{equation}
  a_t = b_t + c_t
\end{equation}
\end{document}
`;
await p.evaluate((d) => window.texbench.app.project.write('main.tex', d, { open: true }), doc);
await p.evaluate(() => window.texbench.app.editor.view.dispatch({ selection: { anchor: 0 } }));
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) !== 'true') await p.click('.vz-switch');
await sleep(2500);
const src = () => p.evaluate(() => window.texbench.app.editor.view.state.doc.toString());
const compile = async () => { await p.evaluate(() => document.getElementById('compileBtn').click()); await sleep(500); return waitCompiled(); };
const overfull = () => p.evaluate(() => (window.texbench.app.lastResult?.log || '').match(/Overfull \\hbox[^\n]*/g) || []);

// before: the PDF has overfull lines (the equations run into the margin)
let st = await compile(); ok(/Compiled/.test(st), 'compiles before: ' + st);
const before = await overfull(); console.log('    overfull before:', before.length);
ok(before.length >= 1, 'the long equations are too wide for the PDF to begin with');

// on screen: the align row is broken and its numbers show (no overflow)
const fit = await p.evaluate(() => [...document.querySelectorAll('.vz-dmath')].map(el => { const s = el.querySelector('svg'); const r = s.getBoundingClientRect(), c = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(c.width), el.textContent.length, [...el.querySelectorAll('svg')].length]; }));
ok(fit.every(([w, c]) => w <= c + 2), 'on the page every equation fits its column: ' + JSON.stringify(fit));

// the hover bar has Wrap; it wraps the align
const hover = async (i) => { await p.mouse.move(5, 5); await sleep(150); const e = (await p.$$('.vz-dmath'))[i]; const r = await e.boundingBox(); await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 3 }); await sleep(500); };
await hover(1);
const hasWrap = await p.evaluate(() => !!document.querySelector('.vz-hoverbar .vz-wrapbtn'));
ok(hasWrap, 'the floating (hover) bar has a Wrap button');
await p.evaluate(() => document.querySelector('.vz-hoverbar .vz-wrapbtn').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))); await sleep(600);
let s = await src(); console.log(s.slice(s.indexOf('\\begin{align}'), s.indexOf('\\end{align}') + 11));
const al = s.slice(s.indexOf('\\begin{align}'), s.indexOf('\\end{align}'));
ok(/\\nonumber \\\\\n\s*&\\quad \+/.test(al), 'the long align row becomes continuation rows (&\\quad + …) with \\nonumber on all but the last');
ok(/\\phi_7 T_t \\label\{eq:y\}/.test(al) || /T_t \\label\{eq:y\}/.test(al), 'the label stays on the last piece');
ok(/C_t &= c_t/.test(al), 'the short row is untouched');
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(400);
ok((await src()).includes(ROW + ' \\label{eq:y}'), 'Ctrl+Z puts the row back as it was');

// the in-place edit bar has Wrap too; it wraps the single-line equation as equation + split
await p.mouse.move(5, 5); await sleep(200);
const e0 = (await p.$$('.vz-dmath'))[0]; await e0.click(); await p.waitForSelector('.vz-edit math-field', { timeout: 8000 }); await sleep(500);
ok(await p.evaluate(() => !!document.querySelector('.vz-edit .vz-wrapbtn')), 'the edit bar has a Wrap button');
await p.evaluate(() => document.querySelector('.vz-edit .vz-wrapbtn').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))); await sleep(700);
s = await src(); console.log(s.slice(s.indexOf('\\begin{equation}'), s.indexOf('\\end{equation}') + 14));
ok(/\\begin\{equation\}\\label\{eq:long\}\n\s*\\begin\{split\}[\s\S]*\\\\[\s\S]*\\end\{split\}\n\\end\{equation\}/.test(s), 'the single-line equation becomes equation + split, label kept');

// a short equation: nothing to do
await hover(2); await p.evaluate(() => document.querySelector('.vz-hoverbar .vz-wrapbtn')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))); await sleep(400);
ok((await src()).includes('a_t = b_t + c_t\n\\end{equation}'), 'a short equation is left alone');
const toast = await p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '));
ok(/It already fits the page/.test(toast), 'and says it already fits: ' + toast.slice(0, 120));

// wrap every long equation in the file (the align again), then the PDF has no overfull equation lines
await hover(1);
await p.evaluate(() => [...document.querySelectorAll('.vz-hoverbar button')].find(x => /^More:/.test(x.title)).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))); await sleep(300);
await p.evaluate(() => [...document.querySelectorAll('.menu button, .menu [role=menuitem]')].find(x => /Wrap every long equation/.test(x.textContent)).click()); await sleep(700);
s = await src(); ok(/\\nonumber/.test(s) && /\\begin\{split\}/.test(s), 'Wrap every long equation in this file wraps the rest');
st = await compile(); ok(/Compiled/.test(st), 'compiles after: ' + st);
const after = await overfull(); console.log('    overfull after:', after);
ok(after.length < before.length && after.length === 0, 'the PDF has no overfull lines any more (the equations wrap in the PDF)');
const refs = await p.evaluate(() => (window.texbench.app.lastResult?.log || '').match(/undefined references|Reference .* undefined/g) || []);
ok(!refs.length, 'the label still works: ' + refs.join(' '));
await p.screenshot({ path: '/tmp/r13wrap.png' });
console.log(errs.filter(e => !/404/.test(e)).slice(0, 5)); await b.close();
process.exit(fails ? 1 : 0);
