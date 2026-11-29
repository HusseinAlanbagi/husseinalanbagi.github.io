// Round 12: scrolling cost in the code view and the Visual view of a long paper.
import { open } from './t_app.mjs';
const { b, p, errs } = await open();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
await p.waitForSelector('body.ready', { timeout: 30000 }); await sleep(800);
const THR = +(process.argv.find(a => a.startsWith('--cpu='))?.slice(6) || 1);
if (THR > 1) { const c0 = await p.target().createCDPSession(); await c0.send('Emulation.setCPUThrottlingRate', { rate: THR }); console.log('CPU slowed x' + THR); }
let body = '';
for (let s = 1; s <= 30; s++) {
  body += `\\section{Part ${s}}\\label{sec:${s}}\n`;
  for (let k = 1; k <= 4; k++) {
    body += `\\subsection{Sub ${s}.${k}}\n` + `Households in part ${s} maximise utility as in \\citet{calvo1983} and eq.~\\eqref{eq:${s}${k}}, with $\\beta\\in(0,1)$ and $c_t>0$. `.repeat(6) + '\n\n'
      + `\\begin{equation}\\label{eq:${s}${k}}\n  y_{t} = \\mathbb{E}_t y_{t+1} - \\frac{1}{\\sigma}\\left(i_t - \\mathbb{E}_t\\pi_{t+1} - r^n_t\\right) + \\varepsilon_t\n\\end{equation}\n`
      + `\\begin{align}\n  \\hat{\\pi}_t &= \\beta \\mathbb{E}_t \\hat{\\pi}_{t+1} + \\kappa \\tilde{y}_t \\label{eq:pc${s}${k}}\\\\\n  i_t &= \\phi_\\pi \\pi_t + \\phi_y y_t + v_t\n\\end{align}\n\n`;
  }
  body += `\\begin{table}[h]\\centering\\caption{Values ${s}}\\label{tab:${s}}\n\\begin{tabular}{lcc}\\hline\nParameter & Value & Source\\\\\\hline\n$\\beta$ & 0.99 & Gal\\'i\\\\\n$\\sigma$ & 1 & --\\\\\\hline\n\\end{tabular}\\end{table}\n\n`;
}
const doc = `\\documentclass{article}\n\\usepackage{amsmath,amssymb}\n\\usepackage{natbib}\n\\begin{document}\n${body}\\bibliography{references}\n\\end{document}\n`;
await p.evaluate((d) => window.texbench.app.project.write('long.tex', d, { open: true }), doc);
const CSS = process.argv.find(a => a.startsWith('--css='))?.slice(6); if (CSS) await p.addStyleTag({ content: CSS });
console.log('lines:', await p.evaluate(() => window.texbench.app.editor.view.state.doc.lines));

await p.evaluate(() => {
  window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(e.duration); }).observe({ type: 'longtask', buffered: false });
});
const scroll = async (label) => {
  await p.evaluate(() => { const v = window.texbench.app.editor.view; v.scrollDOM.scrollTop = 0; window.__lt.length = 0; });
  await sleep(800);
  await p.evaluate(() => { window.__lt.length = 0; });
  const box = await p.evaluate(() => { const r = window.texbench.app.editor.view.scrollDOM.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await p.mouse.move(box.x, box.y);
  const res = await p.evaluate(async () => {
    const v = window.texbench.app.editor.view, sd = v.scrollDOM; const frames = []; const blanks = [];
    let last = performance.now(), going = true;
    const tick = (t) => { frames.push(t - last); last = t; if (going) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    // blank check: fraction of the visible area with no drawn line or widget
    const blankFrac = () => { const r = sd.getBoundingClientRect(); let empty = 0, n = 0; for (let y = r.top + 10; y < r.bottom - 10; y += 20) { n++; const el = document.elementFromPoint(r.left + 80, y); if (!el || el === sd || el === v.contentDOM || el.classList.contains('cm-scroller')) empty++; } return empty / n; };
    const t0 = performance.now();
    for (let i = 0; i < 120; i++) { sd.scrollTop += 120; await new Promise(r => setTimeout(r, 16)); blanks.push(blankFrac()); }
    going = false; const total = performance.now() - t0;
    frames.sort((a, b) => a - b);
    return { total, p50: frames[frames.length >> 1], p95: frames[Math.floor(frames.length * 0.95)], max: frames[frames.length - 1], slow: frames.filter(f => f > 50).length, blankMax: Math.max(...blanks), blankAvg: blanks.reduce((a, b) => a + b, 0) / blanks.length };
  });
  const lt = await p.evaluate(() => window.__lt.slice());
  console.log(label.padEnd(26), `120 steps ${res.total.toFixed(0)} ms · frame p50 ${res.p50.toFixed(1)} p95 ${res.p95.toFixed(1)} max ${res.max.toFixed(0)} · >50ms frames ${res.slow} · long tasks ${lt.length} (max ${lt.length ? Math.max(...lt).toFixed(0) : 0}) · blank avg ${(res.blankAvg * 100).toFixed(0)}% max ${(res.blankMax * 100).toFixed(0)}%`);
};
const vis = async (on) => { const cur = (await p.$eval('.vz-switch', e => e.getAttribute('aria-checked'))) === 'true'; if (cur !== on) await p.click('.vz-switch'); await sleep(2500); };
await vis(false); await scroll('code view'); await scroll('code view again');
await vis(true); if (process.argv.includes('--blur')) await p.evaluate(() => { document.activeElement?.blur(); });
await scroll('visual, first pass'); await scroll('visual, second pass');
if (process.argv.includes('--profile')) {
  await p.evaluate(() => { window.texbench.app.editor.view.scrollDOM.scrollTop = 0; }); await sleep(500);
  const cdp = await p.target().createCDPSession(); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
  await p.evaluate(async () => { const sd = window.texbench.app.editor.view.scrollDOM; for (let i = 0; i < 120; i++) { sd.scrollTop += 120; await new Promise(r => setTimeout(r, 16)); } });
  const { profile } = await cdp.send('Profiler.stop');
  const self = new Map(); const byId = new Map(profile.nodes.map(n => [n.id, n])); const dt = profile.timeDeltas; const cnt = new Map();
  profile.samples.forEach((id, i) => cnt.set(id, (cnt.get(id) || 0) + (dt[i] || 0)));
  for (const [id, us] of cnt) { const n = byId.get(id); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) || 0) + us); }
  const parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n);
  const callers = (name) => { const m = new Map(); for (const [id, us] of cnt) { let n = byId.get(id); if (n.callFrame.functionName !== name) continue; let q = parent.get(n.id), chain = []; while (q && chain.length < 7) { chain.push((q.callFrame.functionName || 'anon') + ':' + q.callFrame.url.split('/').pop().split('?')[0] + ':' + q.callFrame.lineNumber); q = parent.get(q.id); } const k = chain.join(' < '); m.set(k, (m.get(k) || 0) + us); } return [...m].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, us]) => '   ' + (us / 1000).toFixed(1) + ' ms ' + k).join('\n'); };
  for (const nm of (process.argv.find(a => a.startsWith('--who='))?.slice(6) || 'collapse').split(',')) console.log(nm + ' callers:\n' + callers(nm)); console.log('getBoundingClientRect callers:\n' + callers('getBoundingClientRect'));
  console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, us]) => (us / 1000).toFixed(1).padStart(7) + ' ms  ' + k).join('\n'));
}
if (process.argv.includes('--trace')) {
  await p.evaluate(() => { window.texbench.app.editor.view.scrollDOM.scrollTop = 0; }); await sleep(800);
  await p.tracing.start({ path: '/tmp/scroll-trace.json', categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink'] });
  await p.evaluate(async () => { const sd = window.texbench.app.editor.view.scrollDOM; for (let i = 0; i < 120; i++) { sd.scrollTop += 120; await new Promise(r => setTimeout(r, 16)); } });
  await p.tracing.stop();
}
console.log(errs.slice(0, 3)); await b.close();
