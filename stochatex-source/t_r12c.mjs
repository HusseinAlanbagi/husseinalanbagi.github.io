// Round 12 item 13: a click on a symbol of a drawn equation puts the cursor on that symbol; no visible editor;
// arrows move between text and equations.
import { open } from './t_app.mjs';
const { b, p, errs } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1000);
const doc = String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
Before the equation.
\begin{equation}\label{eq:one}
  y_t = c_t + \beta k_{t-1}
\end{equation}
Text with $a + b$ inline and more.
\begin{equation}
  \frac{x_t}{z_t} = w
\end{equation}
\end{document}
`;
await p.evaluate((d) => window.texbench.app.project.write('main.tex', d, { open: true }), doc);
await p.evaluate(() => window.texbench.app.editor.view.dispatch({ selection: { anchor: 0 } }));
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) !== 'true') await p.click('.vz-switch');
await p.click('.vz-more'); await sleep(200);
await p.evaluate(() => [...document.querySelectorAll('.vz-seg button')].find(x => /^Page/.test(x.textContent)).click()); await sleep(200);
await p.keyboard.press('Escape'); await sleep(2500);
const src = () => p.evaluate(() => window.texbench.app.editor.view.state.doc.toString());
const body1 = async () => (await src()).match(/\\label\{eq:one\}\n([\s\S]*?)\n\\end\{equation\}/)[1].trim();
// the n-th drawn symbol of the n-th display equation, clicked on its left or right half
async function clickGlyph(eq, k, right) {
  const pt = await p.evaluate((eq, k, right) => {
    const el = document.querySelectorAll('.vz-dmath')[eq];
    const gs = [...el.querySelectorAll('svg use[data-c], svg text')].filter(g => !g.closest('svg[data-labels]'));
    const r = gs[k].getBoundingClientRect(); return { x: right ? r.right - 1 : r.left + 1, y: (r.top + r.bottom) / 2, n: gs.length, c: gs[k].getAttribute('data-c') };
  }, eq, k, right);
  await p.mouse.click(pt.x, pt.y); await p.waitForSelector('.vz-edit math-field', { timeout: 8000 }); await sleep(400);
  return pt;
}
const shot = (path) => p.evaluate(() => { const el = document.querySelector('.vz-dmath, .vz-edit'); const r = el.getBoundingClientRect(); return { top: r.top, h: r.height }; });
const before = await shot(); if (process.argv.includes('--shots')) await p.screenshot({ path: '/tmp/eq_before.png', clip: { x: 300, y: 100, width: 800, height: 260 } });
const t0 = Date.now();
// symbols of y_t = c_t + β k_{t-1}: y t = c t + β k t − 1 → index 3 is "c"
let pt = await clickGlyph(0, 3, false);
const ms = Date.now() - t0;
await p.keyboard.type('Q'); await sleep(300);
let t = await body1(); console.log('    clicked symbol', pt.c, 'of', pt.n, '→', t, `(${ms} ms to edit)`);
ok(/=\s*Qc_t/.test(t), 'a click on the left half of c puts the cursor before c');
const after = await shot(); if (process.argv.includes('--shots')) { await p.mouse.move(5, 500); await sleep(300); await p.screenshot({ path: '/tmp/eq_after.png', clip: { x: 300, y: 100, width: 800, height: 260 } }); }
console.log('    equation block before/after:', before, after);
ok(after.top >= before.top - 3, 'the equation block keeps its place; its bar has its own row above it (' + Math.round(after.top - before.top) + ' px)');
ok(await p.evaluate(() => { const mf = document.querySelector('.vz-edit math-field'); const cs = getComputedStyle(mf); return cs.borderTopColor === 'rgba(0, 0, 0, 0)' || cs.borderTopStyle === 'none'; }), 'the field has no frame');
await p.keyboard.press('Escape'); await sleep(400);
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(300);
// right half of β (index 6) → after β
pt = await clickGlyph(0, 6, true); await p.keyboard.type('Q'); await sleep(300);
t = await body1(); console.log('    →', t);
ok(/\\beta\s*Q\s*k_\{t-1\}|\\beta Qk/.test(t), 'a click on the right half of β puts the cursor after β');
await p.keyboard.press('Escape'); await sleep(400);
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(300);
// denominator of a fraction: x t z t w → index 2 is z
pt = await clickGlyph(1, 2, false); await p.keyboard.type('Q'); await sleep(300);
t = (await src()).match(/\\frac\{[^}]*\}\{[^}]*\}/)?.[0]; console.log('    →', t);
ok(/\\frac\{x_t\}\{Qz_t\}/.test(t || ''), 'a click on z in the denominator puts the cursor there');
await p.keyboard.press('Escape'); await sleep(400);
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(300);
// arrows: → before inline maths goes in; → at its end comes out
await p.evaluate(() => { const v = window.texbench.app.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('$a + b$') } }); }); await sleep(200);
await p.keyboard.press('ArrowRight'); await sleep(600);
ok(await p.$('.vz-edit math-field') !== null, '→ just before inline maths goes into it');
await p.keyboard.type('Z'); await sleep(200);
for (let i = 0; i < 8 && await p.$('.vz-edit math-field'); i++) { await p.keyboard.press('ArrowRight'); await sleep(120); }
await sleep(300);
ok(await p.$('.vz-edit math-field') === null, '→ at its end leaves it');
const s = await src(); const cur = await p.evaluate(() => window.texbench.app.editor.view.state.selection.main.head);
ok(/\$Za\+b\$|\$Za \+ b\$/.test(s), 'typing went into the maths: ' + (s.match(/\$[^$]*\$/) || [''])[0]);
ok(s.slice(cur, cur + 4) === ' inl', 'and the cursor is right after it in the text');
console.log(errs.slice(0, 5)); await b.close();
process.exit(fails ? 1 : 0);
