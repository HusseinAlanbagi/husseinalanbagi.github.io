// Round 12 items 10–12: copy as written, the hover bar (with align rows), commenting out and partial compiles.
import { open } from './t_app.mjs';
const { b, p, errs, waitCompiled } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
await b.defaultBrowserContext().overridePermissions('http://localhost:' + (process.env.PORT || 8123), ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1000);
const doc = String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
\section{Model}
Households maximise utility.

\begin{equation}\label{eq:one}
  y_t = c_t + i_t
\end{equation}
\[
  k_t = (1-\delta) k_{t-1}
\]
\begin{align}
  a_t &= b_t \label{eq:a} \\
  c_t &= d_t \\
  e_t &= f_t
\end{align}
\section{Policy}
The rule is \eqref{eq:p}.
\begin{equation}\label{eq:p}
  i_t = \phi \pi_t
\end{equation}
\section{Data}
See \eqref{eq:one}.

${'Filler paragraph for scrolling. '.repeat(40)}

${'More filler text here. '.repeat(40)}
\end{document}
`;
await p.evaluate((d) => window.texbench.app.project.write('main.tex', d, { open: true }), doc);
await p.evaluate(() => window.texbench.app.editor.view.dispatch({ selection: { anchor: 0 } }));
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) !== 'true') await p.click('.vz-switch');
await p.click('.vz-more'); await sleep(200);
await p.evaluate(() => [...document.querySelectorAll('.vz-seg button')].find(x => /^Page/.test(x.textContent)).click()); await sleep(200);
await p.keyboard.press('Escape'); await sleep(1800);
const src = () => p.evaluate(() => window.texbench.app.editor.view.state.doc.toString());
const clip = () => p.evaluate(() => navigator.clipboard.readText());
const hover = async (i, frac = 0.5) => { await p.mouse.move(5, 5); await sleep(150); const e = (await p.$$('.vz-dmath'))[i]; const r = await e.boundingBox(); await p.mouse.move(r.x + r.width / 2, r.y + r.height * frac, { steps: 3 }); await sleep(450); return r; };
const barBtn = (title) => p.evaluate((t) => { const b = [...document.querySelectorAll('.vz-hoverbar button')].find(x => (x.getAttribute('title') || '').startsWith(t)); if (!b) return false; b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); return true; }, title);

// item 12 + 11: hover the first equation, copy as written (no label)
await hover(0);
ok(await p.$('.vz-hoverbar') !== null, 'the hover bar appears on an equation without clicking');
ok(await p.$('.vz-edit math-field') === null, 'the equation is not opened by hovering');
await barBtn('Copy the equation as written'); await sleep(300);
let c = await clip(); console.log('    copied:', JSON.stringify(c));
ok(/^\\begin\{equation\}[\s\S]*y_t = c_t \+ i_t[\s\S]*\\end\{equation\}$/.test(c) && !/\\label/.test(c), 'copy keeps \\begin{equation} … \\end{equation} and leaves the label out');
await hover(1); await barBtn('Copy the equation as written'); await sleep(300);
c = await clip(); ok(/^\\\[[\s\S]*k_t[\s\S]*\\\]$/.test(c), 'a \\[ … \\] equation copies as \\[ … \\]: ' + JSON.stringify(c));
// rows of the align: hover the second row, delete it
const r2 = await hover(2, 0.5);
const rowLab = await p.evaluate(() => { const b = document.querySelector('.vz-hb-rowbtn:not([hidden])'); return b ? b.textContent : ''; });
ok(/^Row 2/.test(rowLab), 'hovering the middle row of an align offers its row actions: ' + rowLab);
await p.evaluate(() => document.querySelector('.vz-hb-rowbtn').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))); await sleep(200);
await p.evaluate(() => [...document.querySelectorAll('.menu button, .menu [role=menuitem]')].find(x => /Delete this row/.test(x.textContent)).click()); await sleep(400);
let s = await src(); ok(/a_t &= b_t \\label\{eq:a\} \\\\\n\s*e_t &= f_t/.test(s) && !/c_t &= d_t/.test(s), 'Delete row removes only that row');
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(300);
ok(/c_t &= d_t/.test(await src()), 'Ctrl+Z brings the row back');
// duplicate via the hover bar
await hover(0); await barBtn('Duplicate'); await sleep(500);
s = await src(); ok((s.match(/y_t = c_t \+ i_t/g) || []).length === 2, 'Duplicate from the hover bar');
await p.keyboard.press('Escape'); await sleep(200);
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(400);
s = await src(); ok((s.match(/y_t = c_t \+ i_t/g) || []).length === 1, 'and Ctrl+Z removes the copy');
// scrolling hides it
await hover(0); await p.evaluate(() => { window.texbench.app.editor.view.scrollDOM.scrollTop += 30; }); await sleep(200);
ok(await p.$('.vz-hoverbar') === null, 'scrolling hides the hover bar');

// item 10: comment out from \section{Policy} to the end
await p.mouse.move(5, 5);
await p.evaluate(() => { const v = window.texbench.app.editor.view; v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('The rule is') } }); });
await p.evaluate(() => window.texbench.ui ? 0 : 0);
await p.evaluate(() => window.texbench.app.runCommand ? window.texbench.app.runCommand('comment.toEnd') : document.dispatchEvent(new CustomEvent('x')));
await sleep(500);
s = await src();
if (!/stochatex: commented out/.test(s)) { await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control'); await sleep(300); await p.keyboard.type('Comment out from here to the end'); await sleep(300); await p.keyboard.press('Enter'); await sleep(500); s = await src(); }
console.log('    ' + JSON.stringify(s.slice(s.indexOf('\\section{Policy}') - 2, s.indexOf('\\end{document}'))));
ok(/\\section\{Policy\}\n\\iffalse % stochatex: commented out\nThe rule is/.test(s) && /More filler text here\. \n\\fi % stochatex: end of commented out\n\\end\{document\}/.test(s), 'from here to the end: two marker lines, text untouched, before \\end{document}');
await sleep(800);
const cb = await p.$('.vz-cblock-back'); ok(!!cb, 'the grey bar offers Bring it back');
if (cb) { await cb.evaluate(el => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))); await sleep(400); ok((await src()) === doc, 'Bring it back restores the exact text'); }
// a section with a reference into it from elsewhere
await p.evaluate(() => { const v = window.texbench.app.editor.view; v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('Households') } }); });
await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control'); await sleep(300); await p.keyboard.type('Comment out this section'); await sleep(300); await p.keyboard.press('Enter'); await sleep(500);
s = await src(); const toast = await p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '));
ok(/\\section\{Model\}[\s\S]*\\fi % stochatex[^\n]*\n\\section\{Policy\}/.test(s.slice(s.indexOf('\\iffalse') - 20)), 'Comment out this section stops before the next section');
ok(/1 reference/.test(toast) && /eq:one/.test(toast), 'it warns that a reference elsewhere points into it: ' + toast.slice(0, 160));
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(300);
ok((await src()) === doc, 'Ctrl+Z undoes it in one step');

// partial compile
if (!process.argv.includes('--no-compile')) {
  await waitCompiled(180000).catch(() => {});
  await p.evaluate(() => { const v = window.texbench.app.editor.view; v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('Households') } }); });
  await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control'); await sleep(300); await p.keyboard.type('Compile only up to here'); await sleep(300); await p.keyboard.press('Enter');
  await sleep(1500); await waitCompiled(180000).catch(() => {});
  const st = await p.evaluate(() => document.getElementById('status').textContent + ' || ' + (document.getElementById('pdfFresh')?.hidden ? '' : document.getElementById('pdfFresh').textContent));
  console.log('    status:', st); if (!/Partial/.test(st)) console.log(await p.evaluate(() => document.getElementById('logText')?.textContent.split('\n').filter(l => /^!|error/i.test(l)).slice(0, 6).join('\n')));
  ok(/Partial PDF/.test(st), 'Compile only up to here makes a partial PDF and says so');
  ok((await src()) === doc, 'the text is unchanged by a partial compile');
}
console.log(errs.slice(0, 5)); await b.close();
process.exit(fails ? 1 : 0);
