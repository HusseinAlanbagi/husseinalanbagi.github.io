// Round 14: the Dynare notepad in the browser.  node serve.mjs & ; node t_r14mod.mjs
// The page, colours, checks with fixes, autocomplete, the theme; and the link with StochaTeX (rail icon,
// file menu, a project's .mod file opened, edited and saved back through the StochaTeX tab).
import { open } from './t_app.mjs';
import { RBC } from './t_r14models.mjs';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
const { b, p, errs } = await open({ path: 'dynare/' });
p.on('dialog', d => d.accept());
await p.evaluate(() => localStorage.setItem('tb:dynpad:view', '"plain"')); await p.reload(); // the earlier checks look at the text; columns are checked from 3d
await p.waitForSelector('body.ready', { timeout: 30000 });
ok(await p.$('.dp-welcome'), 'with no file open, the welcome offers the MATLAB folder, a file, a new file');

// 1. a good model: no red, colours by type, leads and lags drawn small
await p.evaluate((t) => window.__dynpad.open('rbc.mod', t), RBC); await sleep(1200);
ok((await p.$$('.cm-lintRange-error')).length === 0, 'the RBC model: no red underline');
ok((await p.$$eval('.cm-dy-endo', e => e.map(x => x.textContent))).includes('c'), 'variables are coloured');
ok((await p.$$eval('.cm-dy-param', e => e.map(x => x.textContent))).includes('alpha'), 'parameters are coloured');
ok((await p.$$eval('.cm-dy-exo', e => e.map(x => x.textContent))).includes('e'), 'shocks are coloured');
ok((await p.$$eval('.cm-dy-lag', e => e.map(x => x.textContent))).includes('(+1)'), 'leads and lags are drawn as small marks');
ok(/6 equations · 6 variables/.test(await p.$eval('#counts', e => e.textContent)), 'the status bar counts equations and variables: ' + await p.$eval('#counts', e => e.textContent));
await p.screenshot({ path: '/tmp/r14_good.png' });

// 2. the user's three mistakes
const BAD = 'var Y C CH K; varexo E; parameters ALPHA BETTA;\nALPHA = 0.3; BETTA = 0.99;\nmodel;\n  Y = ALPHA(1-K) + C\n  C = BETTA*C(+1) + Ch;\n  CH = Alpha*Y;\n  K = (1-ALPHA)(K(-1)) + E;\nend;\nshocks;\n  var E; stderr 0.01;\nend;\nstoch_simul(order=1) Y C\n';
await p.evaluate((t) => window.__dynpad.open('slips.mod', t), BAD); await sleep(1200);
const titles = await p.$$eval('.dp-problems .p-row .t', e => e.map(x => x.textContent));
ok(titles.some(t => /Missing \* before the bracket: ALPHA\*/.test(t)), 'x( for x*(: ' + titles.filter(t => /\*/.test(t)).join(' | '));
ok(titles.some(t => /Ch is not declared\. Did you mean CH\?/.test(t)), 'Ch → did you mean CH?');
ok(titles.some(t => /Alpha is not declared\. Did you mean ALPHA\?/.test(t)), 'Alpha → did you mean ALPHA?');
ok(titles.filter(t => /Missing ;/.test(t)).length === 2, 'two missing ; (after an equation, at the end of the file)');
await p.screenshot({ path: '/tmp/r14_bad.png' });
// the hover card, with its fixes
const pos = await p.evaluate(() => { const v = window.__dynpad.view; const i = v.state.doc.toString().indexOf('Ch;'); const c = v.coordsAtPos(i + 1); return { x: c.left, y: (c.top + c.bottom) / 2 }; });
await p.mouse.move(pos.x, pos.y); await sleep(900);
const card = await p.evaluate(() => document.querySelector('.cm-tooltip-lint')?.textContent || '');
ok(/Did you mean CH/.test(card) && /Change to CH/.test(card) && /StochaTeX check/.test(card), 'hovering shows the reason and the fix: ' + card.slice(0, 120));
await p.screenshot({ path: '/tmp/r14_hover.png' });
await p.evaluate(() => [...document.querySelectorAll('.cm-tooltip-lint .cm-diagnosticAction')].find(b => /^Change to CH$/.test(b.textContent))?.click()); await sleep(900);
ok(!(await p.evaluate(() => window.__dynpad.view.state.doc.toString())).includes('+ Ch;'), 'the fix changed Ch to CH');
// fix all of a kind
const clickBar = (re) => p.evaluate((re) => { const b = [...document.querySelectorAll('.dp-problems .p-bar button')].find(x => new RegExp(re).test(x.textContent)); b?.click(); return !!b; }, re);
ok(await clickBar('Add all missing ;'), 'the problems bar offers "Add all missing ;"'); await sleep(900);
ok(await clickBar('Insert all missing \\*'), 'the problems bar offers "Insert all missing *"'); await sleep(900);
const left = await p.$$eval('.dp-problems .p-row', e => e.map(x => x.textContent));
ok(left.filter(t => /Missing/.test(t)).length === 0, 'after the two buttons no missing ; or * is left: ' + left.join(' | '));
ok(await p.evaluate(() => window.__dynpad.view.state.doc.toString().includes('ALPHA*(1-K)')), 'ALPHA(1-K) became ALPHA*(1-K)');
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(500);
ok(await p.evaluate(() => window.__dynpad.view.state.doc.toString().includes('ALPHA(1-K)')), 'Ctrl+Z undoes "Insert all missing *" in one step');

// 3. autocomplete: capitals are ignored when matching, the declared spelling is written
await p.evaluate(() => { const v = window.__dynpad.view, t = v.state.doc.toString(), at = t.indexOf('end;\nshocks'); v.dispatch({ changes: { from: at, insert: '  K = ;\n' }, selection: { anchor: at + 6 } }); v.focus(); });
await p.keyboard.type('ch'); await sleep(700);
const opts = await p.$$eval('.cm-tooltip-autocomplete li', e => e.map(x => x.textContent));
ok(opts.some(o => /^CH/.test(o.replace(/^\W+/, ''))), 'typing "ch" offers CH: ' + opts.slice(0, 5).join(', '));
await p.keyboard.press('Enter'); await sleep(300);
ok(await p.evaluate(() => /K = CH;/.test(window.__dynpad.view.state.doc.toString())), 'Enter writes CH with its capitals');
// command options
await p.evaluate(() => { const v = window.__dynpad.view; v.dispatch({ changes: { from: v.state.doc.length, insert: '\nstoch_simul(order=1, ' }, selection: { anchor: v.state.doc.length + 22 } }); v.focus(); });
await p.keyboard.type('ir'); await sleep(700);
const o2 = await p.$$eval('.cm-tooltip-autocomplete li', e => e.map(x => x.textContent));
ok(o2.some(o => /irf/.test(o)), 'inside stoch_simul( … ) the options are offered: ' + o2.slice(0, 4).join(', '));
await p.screenshot({ path: '/tmp/r14_complete.png' });
await p.keyboard.press('Escape');


// 3b. tidy and copy as LaTeX
await p.evaluate(() => window.__dynpad.open('messy.mod', 'var y c; varexo e; parameters a;\na=1;\nmodel;\ny=a*c+e;   c=y(-1);\nend;\n')); await sleep(800);
await p.evaluate(() => window.__dynpad.tidy()); await sleep(300);
ok(await p.evaluate(() => window.__dynpad.view.state.doc.toString()) === 'var y c; varexo e; parameters a;\na=1;\nmodel;\n  y = a*c+e;\n  c = y(-1);\nend;\n', 'Tidy: indent, one equation per line, spaces around =: ' + JSON.stringify(await p.evaluate(() => window.__dynpad.view.state.doc.toString())));
await p.evaluate(() => { const v = window.__dynpad.view, t = v.state.doc.toString(); v.dispatch({ selection: { anchor: t.indexOf('y = a'), head: t.indexOf('end;') } }); window.__dynpad.copyLatex(); }); await sleep(300);
const tex = await p.evaluate(() => window.__dynpad.copyLatex.last);
ok(/\\begin\{align\}/.test(tex) && /c_\{t\} &= y_\{t-1\}/.test(tex), 'Copy as LaTeX: ' + JSON.stringify(tex));

// 3c. a MATLAB folder (the browser's own storage stands in for a real folder here)
await p.evaluate(async () => {
  const root = await navigator.storage.getDirectory(); const dir = await root.getDirectoryHandle('matlab', { create: true });
  const put = async (n, t) => { const f = await dir.getFileHandle(n, { create: true }); const w = await f.createWritable(); await w.write(t); await w.close(); };
  await put('model.mod', 'var y; varexo e;\n@#include "params.inc"\nmodel;\ny = rho*y(-1) + e;\nend;\nshocks; var e; stderr 0.01; end;\nstoch_simul(order=1) y;\n');
  await put('params.inc', 'parameters rho;\nrho = 0.9;\n');
  const out = await dir.getDirectoryHandle('model', { create: true }); await out.getFileHandle('junk.mod', { create: true });   // Dynare's output folder: hidden
  await window.__dynpad.linkFolder(dir);
}); await sleep(1200);
ok(await p.evaluate(() => window.__dynpad.folder.files.map(f => f.path).join(',')) === 'model.mod,params.inc', 'the folder lists its .mod and .inc files, not Dynare’s output folder');
await p.evaluate(() => window.__dynpad.openFolderFile('model.mod')); await sleep(1200);
ok((await p.$$('.cm-lintRange-error')).length === 0, '@#include "params.inc" is read from the folder: rho is known, no error');
await p.evaluate(() => { const v = window.__dynpad.view; v.dispatch({ changes: { from: 0, insert: '// edited\n' } }); }); await sleep(200);
ok(/Not saved/.test(await p.$eval('#saveState', e => e.textContent)), 'an edit shows Not saved');
await p.keyboard.down('Control'); await p.keyboard.press('s'); await p.keyboard.up('Control'); await sleep(800);
const disk = await p.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('matlab'); return (await (await d.getFileHandle('model.mod')).getFile()).text(); });
ok(disk.startsWith('// edited\n'), 'Ctrl+S writes the file in the folder');
ok(/Saved in/.test(await p.$eval('#saveState', e => e.textContent)), 'and says Saved: ' + await p.$eval('#saveState', e => e.textContent));
await sleep(1100);
await p.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('matlab'); const w = await (await d.getFileHandle('model.mod')).createWritable(); await w.write('// changed in MATLAB\nvar y; varexo e;\n@#include "params.inc"\nmodel;\ny = rho*y(-1) + e;\nend;\n'); await w.close(); await window.__dynpad.refresh(); }); await sleep(500);
ok(await p.evaluate(() => window.__dynpad.view.state.doc.toString().startsWith('// changed in MATLAB')), 'a file changed outside is loaded again when the window comes back');
await p.evaluate(() => { window.__prompt = window.prompt; }); 
await p.evaluate(() => { window.__dynpad.saveTxt(); }); await sleep(400);
await p.evaluate(() => { const i = document.querySelector('.modal-back input'); if (i) { i.value = 'model.txt'; } [...document.querySelectorAll('.modal-back button')].find(b => /OK|Save|Done/i.test(b.textContent))?.click(); }); await sleep(800);
const txt = await p.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('matlab'); try { return await (await (await d.getFileHandle('model.txt')).getFile()).text(); } catch { return null; } });
ok(txt && txt.startsWith('// changed in MATLAB') && await p.evaluate(() => window.__dynpad.cur().name) === 'model.mod', 'Save a copy as .txt writes model.txt in the folder; model.mod stays the open file');
await p.screenshot({ path: '/tmp/r14_folder.png' });


// 3d. descriptions from comments, numbers, the file as blocks
const DESC = "// Small model\nvar\nC           // consumption\t\t\t1\nY           // output\t\t\t2\nK           % capital stock 4\n;\nvarexo E;   // technology shock\nparameters ALPHA BETTA;\n\n// ---- Calibration ----\nALPHA = 0.3;\nBETTA = 0.99;\n\nmodel;\n  // Euler equation\n  C = BETTA*C(+1);\n  Y = ALPHA*K(-1) + E; // production\n  [name='Capital'] K = Y - C;\nend;\n\nshocks; var E; stderr 0.01; end;\nsteady;\nstoch_simul(order=1) Y C;\n";
await p.evaluate((t) => window.__dynpad.open('desc.mod', t), DESC); await sleep(1300);
const hpos = await p.evaluate(() => { const v = window.__dynpad.view; const c = v.coordsAtPos(v.state.doc.toString().indexOf('C = BETTA')); return { x: c.left + 3, y: (c.top + c.bottom) / 2 }; });
for (let k = 0; k < 4; k++) { await p.mouse.move(hpos.x + k, hpos.y); await sleep(250); } await sleep(700);
ok(/C — consumptionvariable 1 of 3 · in 2 equations/.test(await p.evaluate(() => document.querySelector('.cm-tooltip-hover')?.textContent || '')), 'hovering C: its description, number and equations');
await p.mouse.move(5, 5);
await p.evaluate(() => window.__dynpad.toggleCards('columns')); await sleep(600);
const heads = await p.$$eval('.cm-content .dp-card-head', e => e.map(x => x.textContent));
ok(heads.length === 5 && /Declarations.*Small model.*3 variables/.test(heads[0]) && /model.*3 equations/.test(heads[2]) && /Commands.*steady · stoch_simul/.test(heads[4]), 'five blocks with titles and checks: ' + heads.join(' | '));
await p.screenshot({ path: '/tmp/r14_cards.png' });

await p.evaluate(() => [...document.querySelectorAll('.dp-card-head')].find(x => /model/.test(x.textContent) && /equations/.test(x.textContent)).querySelector('.dp-fold').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))); await sleep(400);
ok(await p.$('.cm-foldPlaceholder'), 'the ▾ on a block folds it');
await p.evaluate(() => document.querySelector('.cm-foldPlaceholder').click()); await sleep(300);
ok(!(await p.$('.cm-foldPlaceholder')), 'a click on … shows it again');
// a long model: its header stays in sight while it scrolls
const LONG = 'var ' + Array.from({ length: 60 }, (_, i) => 'x' + i).join(' ') + ';\nvarexo e;\nmodel;\n' + Array.from({ length: 60 }, (_, i) => `  x${i} = 0.5*x${i}(-1) + e;`).join('\n') + '\nend;\n';
await p.evaluate((t) => window.__dynpad.open('long.mod', t), LONG); await sleep(1300);
await p.evaluate(() => { const v = window.__dynpad.view; v.scrollDOM.scrollTop = 900; v.scrollDOM.dispatchEvent(new Event('scroll')); }); await sleep(400);
ok(await p.evaluate(() => { const s = document.getElementById('sticky'); return !s.hidden && /model/.test(s.textContent); }), 'scrolling a long model keeps its header at the top');
await p.screenshot({ path: '/tmp/r14_sticky.png' });
await p.evaluate(() => window.__dynpad.toggleCards()); await sleep(500);
ok((await p.$$('.cm-content .dp-card-head')).length === 0 && await p.$eval('#sticky', e => e.hidden), 'Ctrl+Shift+B switches columns to plain text');
await p.evaluate(() => window.__dynpad.toggleCards()); await sleep(300);
ok(JSON.stringify(await p.$$eval('#viewSw button', e => e.map(x => x.textContent))) === '["Columns","Plain text"]' && await p.$eval('#viewSw button.primary', e => e.textContent) === 'Columns', 'two views only: Columns and Plain text, and it switches back');


// 3e. columns: neat rows; the statement under the cursor shows its text; a line with a problem stays as text
await p.evaluate(() => window.__dynpad.toggleCards('columns'));
await p.evaluate((t) => window.__dynpad.open('cols.mod', t), DESC + 'initval;\n  C = 1; Y = 1;\n  K = 10;\nend;\n'); await sleep(1300);
await p.evaluate(() => { const v = window.__dynpad.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); }); await sleep(300);
const rowsText = await p.$$eval('.dp-row .rw', e => e.map(x => [...x.children].map(c => c.textContent.trim()).join('|')));
ok(rowsText.includes('1|consumption|C|2') && rowsText.includes('3|capital stock|K|2'), 'declarations as # | description | name | equations: ' + rowsText.slice(0, 3).join(' ; '));
ok(rowsText.includes('1||ALPHA|0.3'), 'parameter values as # | description | parameter | value: ' + rowsText.filter(x => /ALPHA\|0\.3/.test(x)).join());
ok(rowsText.some(x => x.startsWith('1|Euler equation|C = BETTA*C(+1)')), 'equations as # | description | equation: ' + rowsText.filter(x => /BETTA\*/.test(x)).join(' ; '));
ok(rowsText.includes('1|consumption|C|1') && rowsText.includes('3|capital stock|K|10'), 'initval as # | description | variable | value');
ok((await p.$$eval('.dp-row .hd', e => e.map(x => x.textContent))).some(t => /#DescriptionVariables · 3Equations/.test(t)), 'column headings, the description right after # in every table');
ok(await p.$eval('.dp-row .n.bad', e => e.textContent) === '3', 'the # of K is amber (its comment says 4)');

{ const seen = await p.evaluate(() => [...document.querySelectorAll('.cm-line')].map(l => l.textContent).filter(t => /^\s*\/\/.*(Calibration|Euler equation)/.test(t))); ok(!seen.length, 'a comment that titles a block or names an equation is not repeated below its header: ' + JSON.stringify(seen)); }
await p.evaluate(() => [...document.querySelectorAll('.cm-content .dp-card-head')].find(x => /Parameter values/.test(x.textContent)).querySelector('.tt').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))); await sleep(200);
await p.evaluate(() => document.querySelector('.dp-desc-in').select()); await p.keyboard.type('Parameter calibration'); await p.keyboard.press('Enter'); await sleep(1300);
ok((await p.evaluate(() => window.__dynpad.view.state.doc.toString())).includes('// ---- Parameter calibration ----'), 'the block title is edited in its header and written into the comment');
await p.evaluate(() => { const v = window.__dynpad.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); }); await sleep(300);
await p.screenshot({ path: '/tmp/r14_cols.png' });
await p.evaluate(() => { const v = window.__dynpad.view; const i = v.state.doc.toString().indexOf('Y = ALPHA'); v.dispatch({ selection: { anchor: i } }); }); await sleep(300);
ok(!(await p.$$eval('.dp-row .rw', e => e.map(x => x.textContent))).some(t => /production/.test(t)) && await p.evaluate(() => [...document.querySelectorAll('.cm-line')].some(l => /\+ E; \/\/ production/.test(l.textContent))), 'the equation under the cursor shows its text, both of its lines');
await p.evaluate(() => { const v = window.__dynpad.view; const i = v.state.doc.toString().indexOf('BETTA = 0.99;'); v.dispatch({ changes: { from: i, to: i + 13, insert: 'BETTA = 0.99' } }); v.dispatch({ selection: { anchor: v.state.doc.length } }); }); await sleep(1300);
ok(await p.evaluate(() => [...document.querySelectorAll('.cm-line')].some(l => l.textContent.trim() === 'BETTA = 0.99')), 'a line with a missing ; stays as text, with its underline');
await p.evaluate(() => { const v = window.__dynpad.view; const t = v.state.doc.toString(); const i = t.indexOf('BETTA = 0.99'); v.dispatch({ changes: { from: i + 12, insert: ';' } }); }); await sleep(1200);
const before = await p.evaluate(() => window.__dynpad.view.state.doc.toString());
await p.evaluate(() => [...document.querySelectorAll('.dp-row .rw')].find(x => /consumption/.test(x.textContent)).querySelector('.nm').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))); await sleep(300);
ok(await p.evaluate((b) => window.__dynpad.view.state.doc.toString() === b && /consumption/.test(window.__dynpad.view.state.doc.lineAt(window.__dynpad.view.state.selection.main.head).text), before), 'a click on a row puts the cursor on its line (and changes nothing)');

// the editor's map of where lines are must match the screen, or a press lands on the line below (title card, headers)
await p.evaluate((t) => window.__dynpad.open('map.mod', t), "// ==========\n// A model\n// Author: A\n// ==========\n" + DESC); await sleep(1300);
for (const where of [0, 99999]) {
  const off = await p.evaluate((w) => new Promise(res => { const v = window.__dynpad.view; v.scrollDOM.scrollTop = w; requestAnimationFrame(() => requestAnimationFrame(() => {
    const bad = []; for (const el of document.querySelectorAll('.cm-content > .cm-line')) { const t = el.textContent.trim(); if (!t || el.querySelector('.dp-row')) continue; const r = el.getBoundingClientRect(); if (r.bottom < 50 || r.top > 850) continue;
      for (const fy of [0.15, 0.5, 0.85]) { const pos = v.posAtCoords({ x: r.left + 30, y: r.top + r.height * fy }); if (pos == null || v.state.doc.lineAt(pos).text.trim() !== t) bad.push(t.slice(0, 20) + '@' + fy); } }
    res(bad); })); }), where);
  ok(off.length === 0, `every text line on screen is found where it is drawn (scrolled ${where ? 'to the end' : 'to the top'}): ` + JSON.stringify(off.slice(0, 5)));
}
await p.evaluate(() => window.__dynpad.view.scrollDOM.scrollTop = 0);
const pr = await p.evaluate(() => { const el = [...document.querySelectorAll('.dp-row .rw')].find(e => /output/.test(e.textContent)); const n = el.querySelector('.n').getBoundingClientRect(), d = el.querySelector('.ds').getBoundingClientRect(); return { x: (n.right + d.left) / 2, y: n.top + n.height / 2 }; });
await p.mouse.click(pr.x, pr.y); await sleep(300);
ok(/^Y\s+\/\//.test(await p.evaluate(() => { const v = window.__dynpad.view; return v.state.doc.lineAt(v.state.selection.main.head).text; })), 'a press in the gap between two columns of a row goes to that row’s line');
await p.evaluate(() => { const v = window.__dynpad.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); }); await sleep(300);
await p.evaluate((t) => { const tb = window.__dynpad.tabs().find(x => x.name === 'cols.mod'); }, null);
// selecting with the mouse in the column view: the layout stays still while the button is held
await p.evaluate(() => { const tb = window.__dynpad.tabs().find(x => x.name === 'cols.mod'); document.querySelectorAll('.dp-tab')[window.__dynpad.tabs().indexOf(tb)].click(); }); await sleep(800);
await p.evaluate(() => { const v = window.__dynpad.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); v.scrollDOM.scrollTop = 0; }); await sleep(400);
const rowAt = (txt) => p.evaluate((t) => { const el = [...document.querySelectorAll('.dp-row .rw')].find(e => e.textContent.includes(t)); const r = el.querySelector('.nm').getBoundingClientRect(); return { x: r.left + 6, y: r.top + r.height / 2 }; }, txt);
const r1 = await rowAt('consumption'), r2 = await rowAt('output');
await p.mouse.move(r1.x, r1.y); await p.mouse.down(); await sleep(150);
ok(await p.evaluate(() => [...document.querySelectorAll('.dp-row .rw')].some(e => /consumption/.test(e.textContent))), 'while the button is held the rows do not change');
for (let k = 1; k <= 6; k++) { await p.mouse.move(r1.x, r1.y + (r2.y - r1.y) * k / 6); await sleep(40); }
await p.mouse.up(); await sleep(400);
const selTxt = await p.evaluate(() => { const v = window.__dynpad.view, s = v.state.selection.main; return v.state.sliceDoc(s.from, s.to); });
ok(/^C\s+\/\/ consumption[\s\S]*\nY\s+\/\/ output\t+2$/.test(selTxt), 'dragging from one row to the next selects those two lines, no more and no less: ' + JSON.stringify(selTxt));

// a selection is shaded, in text lines and over rows (drawn above the block backgrounds)
await p.evaluate(() => { const v = window.__dynpad.view, t = v.state.doc.toString(); v.focus(); v.dispatch({ selection: { anchor: t.indexOf('model;'), head: t.indexOf('end;', t.indexOf('model;')) } }); }); await sleep(500);
const shade = await p.evaluate(() => { const bs = [...document.querySelectorAll('.cm-selectionBackground')].map(b => b.getBoundingClientRect()).filter(r => r.width > 5 && r.height > 5); const layer = document.querySelector('.cm-selectionLayer'); return { n: bs.length, z: getComputedStyle(layer).zIndex, bg: getComputedStyle(document.querySelector('.cm-selectionBackground')).backgroundColor }; });
ok(shade.n > 0 && shade.z === '3' && shade.bg === 'rgb(195, 217, 245)', 'a selection is shaded above the blocks and rows: ' + JSON.stringify(shade));
await p.screenshot({ path: '/tmp/r14_sel.png' });
await p.evaluate(() => { const v = window.__dynpad.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); }); await sleep(300);
// 3f. a description is edited where it is shown, and written where it lives in the file
const editDesc = async (rowRe, value) => {
  await p.evaluate((re) => { const rw = [...document.querySelectorAll('.dp-row .rw')].find(x => new RegExp(re).test([...x.children].map(c => c.textContent).join('|'))); rw.querySelector('.ds.ed').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); }, rowRe);
  await sleep(200); ok(await p.$('.dp-desc-in'), 'clicking a description opens a box to edit it (' + rowRe + ')');
  await p.evaluate(() => { const i = document.querySelector('.dp-desc-in'); i.select(); }); await p.keyboard.type(value); await p.keyboard.press('Enter'); await sleep(1300);
};
const docNow = () => p.evaluate(() => window.__dynpad.view.state.doc.toString());
await editDesc('^1\\|consumption\\|C\\|1$', 'household consumption');
ok(/C\s+\/\/ household consumption\t+1/.test(await docNow()), 'edited from the initval block: the comment on C’s declaration changed, its number kept');
await editDesc('^2\\|\\|BETTA\\|', 'discount factor');
ok(/parameters ALPHA BETTA \(long_name='discount factor'\);/.test(await docNow()), 'a parameter on a line with others gets long_name');
ok((await p.$$eval('.dp-row .rw', e => e.map(x => [...x.children].map(c => c.textContent.trim()).join('|')))).includes('2|discount factor|BETTA|0.99'), 'and the new description shows in the parameter values too');
await editDesc('^3\\|Capital\\|', 'capital accumulation');
ok(/\[name='capital accumulation'\]/.test(await docNow()), 'an equation’s name is edited in its tag');
await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); await sleep(500);
ok(/\[name='Capital'\]/.test(await docNow()), 'Ctrl+Z undoes it');
await p.screenshot({ path: '/tmp/r14_unified.png' });


// 3g. the title section
const HEADED = "// =========================================================================\n// Standard New Keynesian\n// Wholesale (intermediate-good) producers: perfectly competitive\n// Author: A. Researcher\n// University: Some University\n// =========================================================================\nvar y; varexo e;\nmodel;\ny = e;\nend;\n";
await p.evaluate((t) => window.__dynpad.open('headed.mod', t), HEADED); await sleep(1200);
ok(await p.$('.dp-title-card'), 'the title card shows as soon as the file opens (the cursor starts after it)');
const tcard = await p.$eval('.dp-title-card', e => ({ t: e.querySelector('.tt').textContent, by: e.querySelector('.by').textContent, d: [...e.querySelectorAll('.dl')].map(x => x.textContent), st: e.querySelector('.st').textContent, facts: [...e.querySelectorAll('.tile')].map(x => x.textContent), run: e.querySelector('.run').textContent }));
ok(tcard.t === 'Standard New Keynesian' && tcard.by === 'A. Researcher·Some University' && tcard.d[0].startsWith('Wholesale'), 'title card: the title, then the byline (author · university), then the description: ' + JSON.stringify(tcard));
ok(tcard.st === '✓ Ready to run', 'the status says Ready to run when the checks find nothing');
ok(tcard.facts.join('|') === '1 = 1equations = variables|1shock|0parameters', 'live facts: equations = variables, shocks, parameters: ' + tcard.facts.join('|'));
ok(/dynare headedCopyruns nothing yet/.test(tcard.run), 'the run line: the MATLAB command with Copy: ' + tcard.run);
await p.screenshot({ path: '/tmp/r14_title.png' });
await p.evaluate(() => document.querySelector('.dp-title-card .tt').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))); await sleep(200);
await p.evaluate(() => document.querySelector('.dp-desc-in').select()); await p.keyboard.type('A small New Keynesian model'); await p.keyboard.press('Enter'); await sleep(1200);
ok((await docNow()).includes('// A small New Keynesian model\n'), 'the title is edited on the card and written into the comment');
await p.evaluate(() => document.querySelector('.dp-title-card .by [data-key="University"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))); await sleep(200);
await p.evaluate(() => document.querySelector('.dp-desc-in').select()); await p.keyboard.type('University of Baghdad'); await p.keyboard.press('Enter'); await sleep(1200);
ok((await docNow()).includes('// University: University of Baghdad\n'), 'a byline piece is edited the same way');
await p.evaluate(() => document.querySelector('.dp-title-card .add').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))); await sleep(200);
await p.evaluate(() => [...document.querySelectorAll('.menu button')].find(b => b.textContent === 'Email').click()); await sleep(1100);
ok(await p.$('.dp-desc-in'), 'Add a field → Email: the line is added and its value opens for typing');
await p.keyboard.type('a.researcher@uni.edu'); await p.keyboard.press('Enter'); await sleep(1200);
{ const d = await docNow(); ok(/\/\/ Email: a\.researcher@uni\.edu\n\/\/ ={10,}/.test(d), 'the field is written just above the closing rule: ' + JSON.stringify(d.slice(0, 400))); }
await p.evaluate(() => { const v = window.__dynpad.view; v.dispatch({ changes: { from: v.state.doc.length, insert: 'stoch_simul(order=1) y;\nmodel;\nk = e;\nend;\n' } }); v.dispatch({ selection: { anchor: v.state.doc.length } }); }); await sleep(1300);
const t2 = await p.$eval('.dp-title-card', e => ({ st: e.querySelector('.st').textContent, run: e.querySelector('.run .rn').textContent }));
ok(/error/.test(t2.st) && t2.run === 'runs: stoch_simul(order=1)', 'with an error the status turns red and counts it; the run line lists the commands: ' + JSON.stringify(t2));
await p.evaluate(() => document.querySelector('.dp-title-card .st').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))); await sleep(300);
ok(await p.evaluate(() => { const v = window.__dynpad.view, r = window.__dynpad.result(); const first = r.diagnostics.find(d => d.severity === 'error'); return first && v.state.selection.main.head === first.from; }), 'clicking the status goes to the first problem');
const LONGHEAD = "// =====================\n// A model\n// line one\n// line two\n// line three\n// line four\n// =====================\nvar y;\n";
await p.evaluate((t) => window.__dynpad.open('longhead.mod', t), LONGHEAD); await sleep(1200);
ok((await p.$$('.dp-title-card .dl')).length === 4 && !(await p.$('.dp-title-card .lnk')), 'the whole description shows, with no Show all / Show less');
await p.evaluate((t) => window.__dynpad.open('sup.mod', t), "// =====================\n// A model\n// Author: A. Researcher\n// University: Some University\n// Supervisor: Prof. B. Adviser\n// Supervisor: Dr C. Second\n// =====================\nvar y;\n"); await sleep(1200);
const sp = await p.$eval('.dp-title-card', e => ({ sup: e.querySelector('.sup')?.textContent, bold: [...e.querySelectorAll('.bv.strong')].map(x => x.textContent + ':' + getComputedStyle(x).fontWeight) }));
ok(sp.sup === 'SupervisorsProf. B. Adviser·Dr C. Second' && sp.bold.join('|') === 'A. Researcher:600|Some University:600|Prof. B. Adviser:600|Dr C. Second:600', 'the name and the university in bold; supervisors on a line of their own, in bold: ' + JSON.stringify(sp));
await p.screenshot({ path: '/tmp/r14_sup.png', clip: { x: 0, y: 40, width: 1100, height: 260 } });
await p.evaluate((t) => window.__dynpad.open('sup2.mod', t), "// =====================\n// A model\n// Author: A. Researcher\n// =====================\nvar y;\n"); await sleep(1200);
for (const who of ['Prof. B. Adviser', 'Dr C. Second']) {
  await p.evaluate(() => document.querySelector('.dp-title-card .add').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))); await sleep(200);
  await p.evaluate(() => [...document.querySelectorAll('.menu button')].find(b => /^(Supervisor|Another supervisor)$/.test(b.textContent)).click()); await sleep(1100);
  await p.keyboard.type(who); await p.keyboard.press('Enter'); await sleep(1200);
}
ok(/\/\/ Supervisor: Prof\. B\. Adviser\n\/\/ Supervisor: Dr C\. Second\n/.test(await docNow()) && await p.$eval('.dp-title-card .sup', e => e.textContent) === 'SupervisorsProf. B. Adviser·Dr C. Second', 'two supervisors: Add a field offers "Another supervisor"; both show on the card');

await p.evaluate((t) => window.__dynpad.open('bare.mod', t), 'var y; varexo e;\nmodel;\ny = e;\nend;\n'); await sleep(900);
await p.evaluate(() => window.__dynpad.titleSection()); await sleep(1200);
ok(/^\/\/ ={73}\n\/\/ Title of the model\n/.test(await docNow()) && await p.evaluate(() => { const v = window.__dynpad.view, s = v.state.selection.main; return v.state.doc.sliceString(s.from, s.to) === 'Title of the model'; }), 'Add a title section puts one at the top, with the title selected');


await p.evaluate(() => [...document.querySelectorAll('#viewSw button')].find(b => b.textContent === 'Plain text').click()); await sleep(400);
ok((await p.$$('.cm-dy-tag')).length === 0 && (await p.$$('.cm-dy-desc')).length === 0 && await p.$eval('#viewSw button.primary', e => e.textContent) === 'Plain text', 'the Plain text switch in the top bar: no tags or label styling either');
ok((await p.$$('.dp-row')).length === 0 && (await p.$$('.cm-content .dp-card-head')).length === 0 && (await p.$$('.dp-title-card')).length === 0, 'Plain text: no rows, no cards, no title card');
const cc = async () => p.evaluate(() => { const s = [...document.querySelectorAll('.cm-line span')].find(x => /^\/\//.test(x.textContent)); return s ? getComputedStyle(s).color : null; });
const mid = await cc();
await p.evaluate(() => { localStorage.setItem('tb:dynpad:comments', '"dark"'); }); await p.evaluate(() => { document.documentElement.dataset.comment = 'dark'; }); await sleep(200);
const dark = await cc();
ok(mid && dark && mid !== dark && mid === 'rgb(92, 104, 118)', 'comments are darker by default (medium), and the Comments setting changes them: ' + mid + ' → ' + dark);
await p.evaluate(() => { localStorage.removeItem('tb:dynpad:comments'); document.documentElement.dataset.comment = 'medium'; });
await p.evaluate(() => window.__dynpad.toggleCards('columns')); await sleep(300);

// 4. dark theme, from StochaTeX's Appearance setting
await p.evaluate(() => localStorage.setItem('tb:m:dark-mode:theme', '"dark"')); await p.reload(); await p.waitForSelector('body.ready');
ok(await p.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'the theme follows StochaTeX (dark)');
ok((await p.$$('.dp-tab')).length >= 1, 'unsaved files come back after a reload: ' + (await p.$$eval('.dp-tab', e => e.map(x => x.textContent).join(', '))));
await p.screenshot({ path: '/tmp/r14_dark.png' });
await p.evaluate(() => localStorage.removeItem('tb:m:dark-mode:theme'));

// 5. StochaTeX: rail icon, command, file menu, a project .mod file opened and saved through the StochaTeX tab
const app = await b.newPage(); app.on('pageerror', e => errs.push('APP ' + e.message));
await app.goto('http://localhost:' + (process.env.PORT || 8123) + '/index.html'); await app.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1500);
ok(await app.$('.rail-btn.quick[aria-label^="Dynare notepad"]'), 'StochaTeX has the notepad icon on the rail');
await app.evaluate(() => window.texbench.app.project.write('model.mod', 'var y; varexo e;\nmodel;\ny = e;\nend;\n'));
await sleep(500);
const fileBtn = await app.evaluateHandle(() => [...document.querySelectorAll('.tree-file')].find(x => x.title === 'model.mod')?.querySelector('button.more'));
await fileBtn.click(); await sleep(300);
ok(await app.evaluate(() => [...document.querySelectorAll('.menu button')].some(x => x.textContent === 'Open in the Dynare notepad')), 'the file menu of a .mod file has "Open in the Dynare notepad"');
const target = new Promise(res => b.once('targetcreated', res));
await app.evaluate(() => [...document.querySelectorAll('.menu button')].find(x => x.textContent === 'Open in the Dynare notepad').click());
const np = await (await target).page(); np.on('pageerror', e => errs.push('NP ' + e.message)); np.on('console', m => { if (m.type() === 'error') errs.push('NPC ' + m.text()); });
await sleep(3000); console.log('notepad url:', np.url(), errs.slice(-3));
await np.waitForSelector('body.ready', { timeout: 30000 }); await sleep(1500);
ok(await np.evaluate(() => window.__dynpad.cur()?.kind === 'project' && window.__dynpad.view.state.doc.toString().includes('y = e;')), 'the notepad opened model.mod from the project');
await np.evaluate(() => { const v = window.__dynpad.view; v.dispatch({ changes: { from: v.state.doc.toString().indexOf('y = e;'), to: v.state.doc.toString().indexOf('y = e;') + 6, insert: 'y = 0.9*y(-1) + e;' } }); });
await np.click('#saveBtn'); await sleep(800);
ok(await app.evaluate(() => window.texbench.app.project.read('model.mod').includes('0.9*y(-1)')), 'Save wrote it back into the StochaTeX project');
ok(/Saved in the StochaTeX project/.test(await np.$eval('#saveState', e => e.textContent)), 'the notepad says where it saved: ' + await np.$eval('#saveState', e => e.textContent));

ok(errs.filter(e => !/404 .*favicon|apple-touch/.test(e)).length === 0, 'no page errors: ' + errs.slice(0, 5).join(' | '));
await b.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
