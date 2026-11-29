// Round 12 items 1, 2, 3, 5: settings in tabs, focus mode, folding the format bar, keyboard shortcut sheet.
import { open } from './t_app.mjs';
const { b, p, errs } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1000);
// 1. settings
await p.click('#railEnd button[aria-label="Settings"]'); await sleep(400);
const tabs = await p.$$eval('.set-tab', els => els.map(e => e.textContent));
ok(tabs.join(',') === 'Editor,Equations,Compiling,Appearance,Storage,Features,About', 'settings in tabs: ' + tabs.join(', '));
await p.evaluate(() => [...document.querySelectorAll('.set-tab')].find(x => x.textContent === 'Equations').click()); await sleep(200);
const eqText = await p.$eval('.set-body', e => e.textContent);
ok(/Edit equations like text/.test(eqText) && /Typing shortcuts/.test(eqText) && /copy button copies/.test(eqText), 'the Equations tab has the new equation settings');
await p.evaluate(() => { const s = [...document.querySelectorAll('.set-body select')].find(x => [...x.options].some(o => o.value === 'greek')); s.value = 'all'; s.dispatchEvent(new Event('change')); });
ok(await p.evaluate(() => localStorage.getItem('tb:mathShortcuts')) === '"all"', 'choosing a typing-shortcut setting stores it for the equation fields');
await p.evaluate(() => { const s = [...document.querySelectorAll('.set-body select')].find(x => [...x.options].some(o => o.value === 'greek')); s.value = 'greek'; s.dispatchEvent(new Event('change')); });
await p.evaluate(() => [...document.querySelectorAll('.set-tab')].find(x => x.textContent === 'Features').click()); await sleep(200);
ok((await p.$$('.set-body input[role=switch]')).length > 8, 'the Features tab lists the modules');
await p.keyboard.press('Escape'); await sleep(300);
// 2. focus mode
await p.keyboard.down('Control'); await p.keyboard.down('Alt'); await p.keyboard.press('f'); await p.keyboard.up('Alt'); await p.keyboard.up('Control'); await sleep(400);
const vis = await p.evaluate(() => ['rail', 'toolbar', 'bottom', 'top'].map(id => { const e = document.getElementById(id); return id + ':' + (e && e.offsetParent !== null); }).join(' '));
ok(await p.evaluate(() => document.body.classList.contains('focus-mode')) && !/true/.test(vis), 'Ctrl+Alt+F: focus mode hides the rail, bars and status (' + vis + ')');
const edW = await p.evaluate(() => document.querySelector('#ed').getBoundingClientRect().left);
ok(edW < 20, 'the editor moves to the left edge (' + Math.round(edW) + ' px)');
await p.click('#focusExit'); await sleep(300);
ok(!(await p.evaluate(() => document.body.classList.contains('focus-mode'))), 'the “Leave focus mode” button brings everything back');
// 5. shortcut sheet
await p.keyboard.press('F1'); await sleep(400);
const ks = await p.evaluate(() => document.querySelector('.ks-body')?.textContent || '');
ok(/Comment out from here to the end/.test(ks) && /Focus mode/.test(ks), 'F1 opens the shortcut sheet');
ok(/alpha/.test(ks) && !/\bor\b.*\\lor/.test(ks), 'it lists the typing shortcuts that are on (alpha, not or)');
await p.type('.ks-search', 'fraction'); await sleep(200);
ok(await p.evaluate(() => document.querySelectorAll('.ks-body tr').length) >= 1 && await p.evaluate(() => document.querySelectorAll('.ks-body tr').length) < 5, 'search narrows the sheet');
await p.keyboard.press('Escape'); await sleep(300);
// 3. fold the second block of the LaTeX bars
await p.evaluate(() => window.texbench.app.project.write('f.tex', '\\documentclass{article}\\usepackage{amsmath}\\begin{document}\n\\begin{equation}\n  y_t = c_t\n\\end{equation}\n\\end{document}\n', { open: true }));
if ((await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) === 'true') await p.click('.vz-switch');
await sleep(500);
await p.evaluate(() => { const v = window.texbench.app.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('c_t') } }); }); await sleep(800);
ok(await p.$('.vz-cb-fold') !== null, 'the LaTeX bars have a fold button on the second block');
await p.evaluate(() => document.querySelector('.vz-cb-fold').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))); await sleep(300);
ok(await p.evaluate(() => document.querySelector('.vz-codebar-bottom').classList.contains('folded')), 'it folds');
ok(await p.evaluate(() => localStorage.getItem('tb:m:visual-mode:cbFold')) === 'true', 'and stays folded (remembered)');
await p.evaluate(() => document.querySelector('.vz-cb-fold').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))); await sleep(200);
console.log(errs.slice(0, 5)); await b.close();
process.exit(fails ? 1 : 0);
