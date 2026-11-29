// Round 12 items 8 and 9: typing shortcuts and empty scripts in the in-place equation editor.
import { open } from './t_app.mjs';
const { b, p, errs } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1000);
const doc = String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
\begin{equation}\label{eq:one}
  y_t = c_t
\end{equation}
\end{document}
`;
await p.evaluate((d) => window.texbench.app.project.write('main.tex', d, { open: true }), doc);
await p.evaluate(() => window.texbench.app.editor.view.dispatch({ selection: { anchor: 0 } }));
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) !== 'true') await p.click('.vz-switch');
await p.click('.vz-more'); await sleep(200);
await p.evaluate(() => [...document.querySelectorAll('.vz-seg button')].find(x => /^Page/.test(x.textContent)).click()); await sleep(200);
await p.keyboard.press('Escape'); await sleep(1500);
const src = () => p.evaluate(() => window.texbench.app.editor.view.state.doc.toString());
const body = async () => (await src()).match(/\\label\{eq:one\}\n([\s\S]*?)\n\\end\{equation\}/)[1].trim();
const openEq = async () => { const e = await p.$('.vz-dmath'); await e.click(); await p.waitForSelector('.vz-edit math-field', { timeout: 8000 }); await sleep(500); };
const setField = (v) => p.evaluate((v) => { const mf = document.querySelector('.vz-edit math-field'); mf.value = v; mf.dispatchEvent(new Event('input', { bubbles: true })); mf.focus(); mf.position = mf.lastOffset; }, v);
await openEq();
// item 8: words stay letters, Greek still converts
await setField('y_t=c_t'); await p.keyboard.type('+aorb+kinz+dt+alpha', { delay: 40 }); await sleep(400);
let t = await body(); console.log('    source:', t);
ok(/aorb/.test(t) && !/\\lor/.test(t), '"or" stays letters');
ok(/kinz/.test(t) && !/\\in\b/.test(t), '"in" stays letters');
ok(/dt/.test(t) && !/differentialD|\\mathrm\{d\}/.test(t), '"dt" stays letters');
ok(/\\alpha/.test(t), '"alpha" still becomes \\alpha');
// item 9: Backspace on the last letter of a subscript removes the slot
await setField('y_t=c_{k}'); await sleep(100);
await p.evaluate(() => { const mf = document.querySelector('.vz-edit math-field'); mf.position = mf.lastOffset; });
await p.keyboard.press('Backspace'); await sleep(150); await p.keyboard.press('Backspace'); await sleep(300);
t = await body(); console.log('    after Backspace into the subscript and on its letter:', t, '| field:', await p.evaluate(() => document.querySelector('.vz-edit math-field').getValue('latex')));
ok(!/_\{\}|\^\{\}/.test(t) && /=\s*c\s*$/.test(t), 'no empty subscript left in the source');
ok(!/_\{\}/.test(await p.evaluate(() => document.querySelector('.vz-edit math-field').getValue('latex'))), 'no empty subscript left in the field');
await setField('y_t=c^{}'); await sleep(300); t = await body();
ok(!/\^\{\}/.test(t), 'empty superscript never written: ' + t);
await setField('y_t=_{t}'); await sleep(300); t = await body();
ok(/=\s*\{\}_t|=\s*\{\}_\{t\}/.test(t), 'a script without its letter is written on an empty box: ' + t);
// setting: all of MathLive's
await p.keyboard.press('Escape'); await sleep(300);
await p.evaluate(() => localStorage.setItem('tb:mathShortcuts', '"all"'));
await openEq(); await setField('y_t=c'); await p.keyboard.type('+aorb', { delay: 40 }); await sleep(300);
ok(/\\lor/.test(await body()), 'setting "all" brings back or → \\lor');
await p.evaluate(() => localStorage.removeItem('tb:mathShortcuts'));
console.log(errs.slice(0, 3)); await b.close();
process.exit(fails ? 1 : 0);
