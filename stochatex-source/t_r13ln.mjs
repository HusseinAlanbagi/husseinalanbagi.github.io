// Round 13 item 5: \ln (and the other functions) in the in-place equation editor and the full editor.
import { open } from './t_app.mjs';
const { b, p, errs, waitCompiled } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1000);
const doc = String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
Text before.
\begin{equation}\label{eq:one}
  y_t = c_t
\end{equation}
\end{document}
`;
await p.evaluate((d) => window.texbench.app.project.write('main.tex', d, { open: true }), doc);
await p.evaluate(() => window.texbench.app.editor.view.dispatch({ selection: { anchor: 0 } }));
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) !== 'true') await p.click('.vz-switch');
await sleep(1500);
const src = () => p.evaluate(() => window.texbench.app.editor.view.state.doc.toString());
const body = async () => (await src()).match(/\\label\{eq:one\}\n([\s\S]*?)\n\\end\{equation\}/)[1].trim();
const field = () => p.evaluate(() => document.querySelector('.vz-edit math-field').getValue('latex'));
const openEq = async () => { const e = await p.$('.vz-dmath'); await e.click(); await p.waitForSelector('.vz-edit math-field', { timeout: 8000 }); await sleep(500); };
const setField = (v) => p.evaluate((v) => { const mf = document.querySelector('.vz-edit math-field'); mf.value = v; mf.dispatchEvent(new Event('input', { bubbles: true })); mf.focus(); mf.position = mf.lastOffset; }, v);
// select from the first offset whose LaTeX before it is `pre` to the end
const selectAfter = (pre) => p.evaluate((pre) => { const mf = document.querySelector('.vz-edit math-field'); const n = mf.lastOffset; for (let k = 0; k <= n; k++) if (mf.getValue(0, k, 'latex').replace(/\s/g, '') === pre) { mf.selection = { ranges: [[k, n]] }; return true; } return false; }, pre);
const press = (cls) => p.evaluate((cls) => { const s = document.querySelector('.vz-edit .' + cls) || document.querySelector('.' + cls); const bt = s && s.closest('button'); if (!bt) return false; bt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); return true; }, cls);

await openEq();
// 1. the ln button on one symbol: no brackets
await setField('y_t=C_t'); ok(await selectAfter('y_{t}='), 'selected C_t');
ok(await press('fn-ln'), 'the ln button is in the in-place bar'); await sleep(400);
let f = await field(); ok(/=\\ln C_\{?t\}?$/.test(f.replace(/\s+(?=C)/, ' ')), 'ln on one symbol gives \\ln C_t (no brackets): ' + f);
// 2. on a sum: growing brackets
await setField('y_t=1+r_t'); await selectAfter('y_{t}='); await press('fn-ln'); await sleep(400);
f = await field(); ok(/\\ln\\left\(1\+r_\{?t\}?\\right\)/.test(f), 'ln on 1+r_t gives \\ln\\left(1+r_t\\right): ' + f);
// 3. on an accented symbol
await setField('y_t=\\bar{C}'); await selectAfter('y_{t}='); await press('fn-ln'); await sleep(400);
f = await field(); ok(/\\ln\s*\\bar\{C\}$/.test(f), 'ln on \\bar{C} has no brackets: ' + f);
// 4. nothing selected: \ln goes in, typing continues after it (not inside)
await setField('y_t='); await press('fn-ln'); await sleep(200); await p.keyboard.type('x+1', { delay: 40 }); await sleep(400);
f = await field(); ok(/=\\ln\s*x\+1$/.test(f), 'with nothing selected, \\ln then typing x+1 gives \\ln x+1: ' + f);
// 5. typing ln converts; one Backspace removes it whole
await setField('y_t='); await p.keyboard.type('ln', { delay: 60 }); await sleep(300);
f = await field(); ok(/=\\ln$/.test(f.trim()), 'typing ln gives \\ln: ' + f);
await p.keyboard.press('Backspace'); await sleep(300);
f = await field(); ok(/=$/.test(f.trim()) && !/\\ln|l/.test(f.replace('y_{t}', '')), 'one Backspace removes the whole \\ln: ' + f);
// 6. the source is written with \ln
await setField('y_t=C_t'); await selectAfter('y_{t}='); await press('fn-ln'); await sleep(600);
ok(/y_t = \\ln C_t/.test(await body()), 'the paper gets y_t = \\ln C_t: ' + await body());
// 7. f(x) menu: log to a base with a slot to fill, then sin
await setField('y_t=x'); await selectAfter('y_{t}=');
await p.evaluate(() => { const bt = [...document.querySelectorAll('.vz-edit button')].find(x => /^Functions/.test(x.title)); bt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); }); await sleep(300);
const items = await p.evaluate(() => [...document.querySelectorAll('.menu button, .menu [role=menuitem]')].map(x => x.textContent));
ok(items.some(x => /Natural log/.test(x)) && items.some(x => /Log to a base/.test(x)) && items.some(x => /Sine/.test(x)), 'the f(x) menu lists the functions: ' + items.length);
await p.evaluate(() => [...document.querySelectorAll('.menu button, .menu [role=menuitem]')].find(x => /Log to a base/.test(x.textContent)).click()); await sleep(300);
await p.keyboard.type('b', { delay: 40 }); await sleep(300);
f = await field(); ok(/\\log_\{?b\}?\s*x/.test(f), 'Log to a base puts the cursor in the base: ' + f);
// 8. Ω search finds ln by "natural log"
await p.evaluate(() => { const bt = [...document.querySelectorAll('.vz-edit button')].find(x => /^Insert a symbol/.test(x.title)); bt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); }); await sleep(300);
const q = await p.$('.vz-sym input, .vz-sym-pop input, input.vz-sym-q');
if (q) { await q.type('natural log'); await sleep(300); }
const hits = await p.evaluate(() => [...document.querySelectorAll('.vz-sym-c')].map(x => x.title));
ok(hits.includes('\\ln'), 'Ω search "natural log" finds \\ln: ' + hits.join(' '));
await p.keyboard.press('Escape'); await sleep(200);
await p.keyboard.press('Escape'); await sleep(400);
// 9. model check reads \ln as the log, and the paper compiles
const LMr = await p.evaluate(async () => { const LM = await import('./modules/lib/latex-math.js'); return LM.scan('y_t = \\ln C_t').symbols.map(s => s.tex).join(','); });
ok(!/\bl\b|\bn\b/.test(LMr) && /C/.test(LMr), 'the maths reader sees C, not l and n: ' + LMr);
await p.evaluate(() => document.getElementById('compileBtn')?.click() || [...document.querySelectorAll('button')].find(x => /^\s*Compile/.test(x.textContent))?.click());
const st = await waitCompiled(); ok(/Compiled/.test(st), 'the paper compiles: ' + st);

// 10. the full editor: ribbon ln on a selection, and in the LaTeX box
const fp = await b.newPage(); fp.on('pageerror', e => errs.push('FULL ' + e.message));
await fp.goto('http://localhost:' + (process.env.PORT || 8123) + '/equation/index.html'); await sleep(2500);
const r = await fp.evaluate(async () => {
  const sl = (ms) => new Promise(r => setTimeout(r, ms));
  const mf = document.querySelector('math-field'); mf.value = 'y_t=C_t'; mf.dispatchEvent(new Event('input', { bubbles: true })); await sl(200);
  const tab = [...document.querySelectorAll('.rtab')].find(x => x.dataset.k === 'Structures'); tab.click(); await sl(100);
  const n = mf.lastOffset; let k0 = -1; for (let k = 0; k <= n; k++) if (mf.getValue(0, k, 'latex').replace(/\s/g, '') === 'y_{t}=') { k0 = k; break; }
  mf.focus(); mf.selection = { ranges: [[k0, n]] }; await sl(50);
  const bt = [...document.querySelectorAll('.rb')].find(x => /^Natural log/.test(x.title)); if (!bt) return 'no button';
  bt.click(); await sl(300);
  const a = mf.getValue('latex');
  mf.value = 'y_t=1+r_t'; mf.dispatchEvent(new Event('input', { bubbles: true })); await sl(200);
  const n2 = mf.lastOffset; let k1 = -1; for (let k = 0; k <= n2; k++) if (mf.getValue(0, k, 'latex').replace(/\s/g, '') === 'y_{t}=') { k1 = k; break; }
  mf.focus(); mf.selection = { ranges: [[k1, n2]] }; await sl(50); bt.click(); await sl(300);
  return a + ' | ' + mf.getValue('latex');
});
ok(/\\ln C_\{?t\}? \|/.test(r.replace(/\\ln\s+/, '\\ln ')) && /\\ln\\left\(1\+r_\{?t\}?\\right\)$/.test(r), 'full editor: ln C_t on one symbol, ln( … ) on a sum: ' + r);
console.log(errs.filter(e => !/Fetching|404/.test(e)).slice(0, 5)); await b.close();
process.exit(fails ? 1 : 0);
