// Round 14: the Dynare notepad's checks (logic only, no browser).  node t_r14slips.mjs
// Good files must show no errors and no warnings; each slip must show exactly its problem, and every fix,
// applied, must give a file with no error of that kind.
import assert from 'node:assert/strict'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const L = await import(path.join(here, '../stochatex/dynare/lib/mod-lint.js'));
let passed = 0, failed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('  ok  ', name); } catch (e) { failed++; console.log('  FAIL', name, '\n       ', e.message.split('\n').slice(0, 6).join('\n        ')); } };
const lint = (t, o) => L.lintMod(t, o).diagnostics;
const rules = (t, sev) => lint(t).filter(d => !sev || sev.includes(d.severity)).map(d => d.rule);
const apply = (t, fix) => { let s = t; for (const c of [...fix.changes].sort((a, b) => b.from - a.from)) s = s.slice(0, c.from) + c.insert + s.slice(c.to); return s; };
const at = (t, d) => t.slice(d.from, d.to);

import { RBC, NK } from './t_r14models.mjs';

console.log('good files');
test('the RBC model: no errors, no warnings', () => assert.deepEqual(lint(RBC).filter(d => d.severity !== 'info').map(d => `${d.rule}: ${d.title}`), []));
test('the NK model (macros, # local, tags, estimated_params): no errors, no warnings', () => assert.deepEqual(lint(NK).filter(d => d.severity !== 'info').map(d => `${d.rule}: ${d.title}`), []));
test('stats: equations and variables', () => { const r = L.lintMod(RBC); assert.deepEqual(r.stats, { equations: 6, endogenous: 6, shocks: 1, parameters: 6, missingValues: 0, estimated: 0 }); assert.deepEqual(r.commands.map(c => c.text), ['steady', 'check', 'stoch_simul(order=1,irf=40)']); const n = L.lintMod(NK); assert.equal(n.stats.equations, 5); });
test('symbols by type, and lead/lag marks', () => { const r = L.lintMod(RBC); assert.equal(r.symbols.get('c').type, 'endo'); assert.equal(r.symbols.get('e').type, 'exo'); assert.equal(r.symbols.get('alpha').type, 'param'); assert.ok(r.lags.some(l => RBC.slice(l.from, l.to) === '(+1)')); });

console.log('1. x( instead of x*(');
for (const [line, flagged] of [['y = alpha(1-k);', 'alpha'], ['y = c(1+r(-1));', 'c'], ['y = (1-a)(1+b);', ')('], ['y = 2(c-1);', '2('], ['y = alpha(1);', 'alpha'], ['y = betta(r/c(+1));', 'betta']]) {
  test(`${line} is flagged with "Insert *"`, () => {
    const t = `var y c k r a b; varexo e; parameters alpha betta;\nalpha=1; betta=1;\nmodel;\n${line}\nc=e; k=e; r=e; a=e; b=e;\nend;\n`;
    const d = lint(t).find(x => x.rule === 'star.missing');
    assert.ok(d, 'no star.missing: ' + JSON.stringify(rules(t)));
    assert.equal(d.severity, 'error');
    const fix = d.fixes.find(f => /Insert \*/.test(f.label)); assert.ok(fix);
    const fixed = apply(t, fix);
    assert.ok(!lint(fixed).some(x => x.rule === 'star.missing' && x.from === d.from), 'still flagged after the fix:\n' + fixed);
  });
}
for (const line of ['y = c(+1) + k(-1);', 'y = exp(c) + log(k(-1));', 'y = steady_state(c) + sqrt(k);', 'y = c(+1)*(1-k);', 'y = max(c, k) + EXPECTATION(-1)(c);']) {
  test(`${line} is not flagged`, () => {
    const t = `var y c k; varexo e;\nmodel;\n${line}\nc = e; k = c(-1);\nend;\n`;
    assert.deepEqual(rules(t).filter(r => r.startsWith('star')), []);
  });
}
test('c(1) on a variable is a question with two fixes (lead or product)', () => {
  const t = 'var y c; varexo e;\nmodel;\ny = c(1);\nc = e;\nend;\n';
  const d = lint(t).find(x => x.rule === 'star.question');
  assert.ok(d); assert.equal(d.severity, 'info'); assert.equal(d.fixes.length, 2);
  assert.match(apply(t, d.fixes[0]), /y = c\(\+1\);/); assert.match(apply(t, d.fixes[1]), /y = c\*\(1\);/);
  assert.ok(!lint(apply(t, d.fixes[0])).some(x => x.rule === 'star.question'));
});
test('a parameter with a date is an error with "Remove (-1)" and "Insert *"', () => {
  const t = 'var y; varexo e; parameters alpha;\nalpha = 1;\nmodel;\ny = alpha(-1) + e;\nend;\n';
  const d = lint(t).find(x => x.rule === 'lag.param');
  assert.ok(d); assert.deepEqual(d.fixes.map(f => f.label), ['Insert * (multiply)', 'Remove (-1)']);
  assert.match(apply(t, d.fixes[1]), /y = alpha \+ e;/);
});
test('alpha(1-k) in a parameter value and in steady_state_model', () => {
  const t = 'var y k; varexo e; parameters alpha betta;\nbetta = 0.99;\nalpha = betta(1-betta);\nmodel;\ny = alpha*k(-1) + e;\nk = y;\nend;\nsteady_state_model;\nk = alpha(1-alpha);\ny = k;\nend;\n';
  assert.equal(lint(t).filter(x => x.rule === 'star.missing').length, 2);
});
test('"Insert *" on every case in one go (Fix all) gives a clean file', () => {
  const t = 'var y c k; varexo e; parameters alpha;\nalpha = 0.3;\nmodel;\ny = alpha(1-k) + c(1+k(-1));\nc = (1-alpha)(y);\nk = e;\nend;\n';
  const ds = lint(t).filter(x => x.group === 'star');
  assert.equal(ds.length, 3);
  const all = { changes: ds.map(d => d.fixes[0].changes[0]) };
  assert.deepEqual(rules(apply(t, all), ['error']), []);
});

console.log('2. wrong capitals');
const CAP = 'var C CH Y; varexo E; parameters ALPHA BETTA;\nALPHA = 0.3; BETTA = 0.99;\nmodel;\nY = C + Ch;\nCH = Alpha*Y;\nC = BETTA*C(+1) + E + Ch(-1);\nend;\n';
test('Ch → "Did you mean CH?", Alpha → "Did you mean ALPHA?"', () => {
  const ds = lint(CAP).filter(d => d.rule === 'decl.case');
  assert.deepEqual(ds.map(d => `${at(CAP, d)}>${d.title}`), ['Ch>Ch is not declared. Did you mean CH?', 'Alpha>Alpha is not declared. Did you mean ALPHA?', 'Ch>Ch is not declared. Did you mean CH?']);
  assert.ok(ds.every(d => d.severity === 'error'));
});
test('"Change all 2 to CH" fixes every Ch at once; the file is then clean of capitals errors', () => {
  const d = lint(CAP).find(x => x.rule === 'decl.case' && at(CAP, x) === 'Ch');
  const all = d.fixes.find(f => /Change all 2 to CH/.test(f.label)); assert.ok(all, d.fixes.map(f => f.label).join(' | '));
  const t2 = apply(CAP, all); assert.equal((t2.match(/\bCh\b/g) || []).length, 0);
  const a = lint(t2).find(x => at(t2, x) === 'Alpha'); const t3 = apply(t2, a.fixes[0]);
  assert.deepEqual(rules(t3, ['error']), []);
});
test('capitals in every block: parameter value, initval, shocks, estimated_params, commands, steady_state_model', () => {
  const t = 'var CH Y; varexo E; parameters ALPHA;\nAlpha = 0.3;\nmodel;\nY = ALPHA*CH + E;\nCH = Y(-1);\nend;\ninitval;\nCh = 1; Y = 1;\nend;\nshocks;\nvar e; stderr 0.01;\nend;\nestimated_params;\nalpha, beta_pdf, 0.3, 0.1;\nend;\nstoch_simul(order=1) Y Ch;\n';
  const ds = lint(t).filter(d => d.rule === 'decl.case');
  assert.deepEqual(ds.map(d => at(t, d)), ['Alpha', 'Ch', 'e', 'alpha', 'Ch']);
  const s = 'var CH Y; varexo E; parameters ALPHA;\nALPHA = 0.3;\nmodel;\nY = ALPHA*CH + E;\nCH = Y;\nend;\nsteady_state_model;\nCh = 1;\nY = ALPHA*CH;\nend;\n';
  const w = lint(s).find(d => d.rule === 'decl.case'); assert.ok(w); assert.equal(at(s, w), 'Ch'); assert.equal(w.severity, 'warning');
});
test('a near miss (ALHPA) gets "Did you mean ALPHA?"; two names differing only in capitals are a slip', () => {
  const t = 'var Y; varexo E; parameters ALPHA;\nALPHA = 1;\nmodel;\nY = ALHPA + E;\nend;\n';
  const d = lint(t).find(x => x.rule === 'decl.near'); assert.ok(d); assert.match(d.title, /Did you mean ALPHA\?/);
  assert.ok(rules('var C c; varexo e;\nmodel;\nC = e; c = C;\nend;\n').includes('decl.casepair'));
});
test('a name that is simply unknown: "Add to var / varexo / parameters"', () => {
  const t = 'var y; varexo e; parameters a;\na = 1;\nmodel;\ny = a*zz + e;\nend;\n';
  const d = lint(t).find(x => x.rule === 'decl.undeclared'); assert.ok(d);
  assert.deepEqual(d.fixes.map(f => f.label), ['Add to var', 'Add to varexo', 'Add to parameters']);
  assert.match(apply(t, d.fixes[2]), /parameters a zz;/);
});

console.log('3. missing ;');
const cases = [
  ['after a declaration', 'var y c\nvarexo e;\nmodel;\ny = c + e;\nc = e;\nend;\n', 'c'],
  ['after a parameter value', 'var y; varexo e; parameters a b;\na = 1\nb = 2;\nmodel;\ny = a*b + e;\nend;\n', '1'],
  ['after model', 'var y; varexo e;\nmodel\ny = e;\nend;\n', 'model'],
  ['between two equations', 'var y c; varexo e;\nmodel;\ny = c + e\nc = e;\nend;\n', 'e'],
  ['before end;', 'var y; varexo e;\nmodel;\ny = e\nend;\n', 'e'],
  ['before an equation tag', "var y c; varexo e;\nmodel;\ny = c + e\n[name='c']\nc = e;\nend;\n", 'e'],
  ['after end', 'var y; varexo e;\nmodel;\ny = e;\nend\nshocks;\nvar e; stderr 1;\nend;\n', 'end'],
  ['in a shocks block', 'var y; varexo e;\nmodel;\ny = e;\nend;\nshocks;\nvar e\nstderr 0.01;\nend;\n', 'e'],
  ['in initval', 'var y c; varexo e;\nmodel;\ny = c + e;\nc = e;\nend;\ninitval;\ny = 1\nc = 1;\nend;\n', '1'],
  ['after a command', 'var y; varexo e;\nmodel;\ny = e;\nend;\nsteady\ncheck;\n', 'steady'],
  ['at the end of the file', 'var y; varexo e;\nmodel;\ny = e;\nend;\nstoch_simul(order=1) y', 'y'],
];
for (const [name, t, word] of cases) test(`missing ; ${name}`, () => {
  const ds = lint(t).filter(d => d.rule === 'semi.missing');
  assert.equal(ds.length, 1, JSON.stringify(lint(t).map(d => d.rule + ':' + at(t, d))));
  assert.equal(at(t, ds[0]), word, 'underlined at the end of the line where it belongs');
  const fixed = apply(t, ds[0].fixes[0]);
  assert.deepEqual(rules(fixed, ['error']), [], fixed);
});
for (const [name, t] of [
  ['an equation over several lines, operator at the end', 'var y c k; varexo e; parameters a;\na = 1;\nmodel;\ny = a*c +\n    k(-1);\nc = e; k = c;\nend;\n'],
  ['an equation over several lines, operator at the start', 'var y c k; varexo e; parameters a;\na = 1;\nmodel;\ny = a*c\n    + k(-1)\n    - e;\nc = e; k = c;\nend;\n'],
  ['an open bracket at the end of the line', 'var y c k; varexo e; parameters a;\na = 1;\nmodel;\ny = a*(\n  c + k(-1));\nc = e; k = c;\nend;\n'],
  ['a declaration over several lines', 'var y c\n    k;\nvarexo e;\nmodel;\ny = c; c = e; k = y;\nend;\n'],
  ['a tag on its own line', "var y; varexo e;\nmodel;\n[name='y']\ny = e;\nend;\n"],
  ['stoch_simul with its list over two lines', 'var y c; varexo e;\nmodel;\ny = e; c = y;\nend;\nshocks; var e; stderr 1; end;\nstoch_simul(order=1) y\n  c;\n'],
]) test(`no ; asked for: ${name}`, () => assert.deepEqual(rules(t).filter(r => r === 'semi.missing'), []));
test('"Add all missing ;" (all fixes together) gives a clean file', () => {
  const t = 'var y c\nvarexo e;\nmodel\ny = c + e\nc = e\nend\nstoch_simul(order=1) y\n';
  const ds = lint(t).filter(d => d.rule === 'semi.missing'); assert.equal(ds.length, 6);
  const all = { changes: ds.map(d => d.fixes[0].changes[0]) };
  const fixed = apply(t, all); assert.deepEqual(rules(fixed, ['error']), [], fixed);
});

console.log('other errors and slips');
const R = (t) => rules(t);
test('the number of equations differs from the number of variables', () => { const t = 'var y c k; varexo e;\nmodel;\ny = c + e;\nc = y(-1);\nend;\n'; assert.ok(R(t).includes('count.mismatch')); });
test('end; missing for a block, and an end; too many', () => {
  const t = 'var y; varexo e;\nmodel;\ny = e;\nshocks;\nvar e; stderr 1;\nend;\n'; const d = lint(t).find(x => x.rule === 'block.noend'); assert.ok(d);
  assert.deepEqual(rules(apply(t, d.fixes[0]), ['error']), []);
  assert.ok(R('var y; varexo e;\nmodel;\ny = e;\nend;\nend;\n').includes('block.strayend'));
});
test('unbalanced brackets', () => { assert.ok(R('var y; varexo e;\nmodel;\ny = (e + 1;\nend;\n').includes('bracket.unbalanced')); assert.ok(R('var y; varexo e;\nmodel;\ny = e) + 1;\nend;\n').includes('bracket.unbalanced')); });
test('declared twice, two kinds, function names and Dynare names as symbols', () => {
  assert.ok(R('var y y; varexo e;\nmodel;\ny = e;\nend;\n').includes('decl.twice'));
  assert.ok(R('var y; varexo y;\nmodel;\ny = 1;\nend;\n').includes('decl.twotypes'));
  assert.ok(R('var y exp; varexo e;\nmodel;\ny = e; exp = y;\nend;\n').includes('decl.reserved'));
});
test('misspelt option (irfs=) → "Did you mean irf?"; unknown option → a warning only', () => {
  const t = 'var y; varexo e;\nmodel;\ny = e;\nend;\nshocks; var e; stderr 1; end;\nstoch_simul(order=1, irfs=20) y;\n';
  const d = lint(t).find(x => x.rule === 'option.misspelt'); assert.ok(d); assert.match(d.title, /Did you mean irf\?/); assert.equal(d.severity, 'error');
  const u = lint(t.replace('irfs=20', 'frobnicate')).find(x => x.rule === 'option.unknown'); assert.ok(u); assert.equal(u.severity, 'warning');
});
test('misspelt and removed commands', () => {
  assert.ok(R('var y; varexo e;\nmodel;\ny = e;\nend;\nstoch_simull(order=1);\n').includes('cmd.misspelt'));
  assert.ok(R('var y; varexo e;\nmodel;\ny = e;\nend;\ndynare_sensitivity;\n').includes('cmd.removed'));
});
test('shocks: a variance for a parameter; estimated_params: a variable, an unknown prior', () => {
  assert.ok(R('var y; varexo e; parameters a;\na=1;\nmodel;\ny = a*e;\nend;\nshocks;\nvar a; stderr 1;\nend;\n').includes('shocks.notshock'));
  const t = 'var y; varexo e; parameters a;\na=1;\nmodel;\ny = a*e;\nend;\nestimated_params;\ne, beta_pdf, 0.5, 0.1;\na, beta, 0.5, 0.1;\nend;\n';
  assert.ok(R(t).includes('estim.notparam')); const p = lint(t).find(x => x.rule === 'estim.prior'); assert.ok(p); assert.match(p.title, /beta_pdf/);
});
test('macro language: @#if without @#endif, @#include of a file that is not there', () => {
  assert.ok(R('@#if 1\nvar y;\n').includes('macro.unclosed'));
  assert.ok(lint('@#include "other.mod"\nvar y; varexo e;\nmodel;\ny = e;\nend;\n', { readFile: () => null }).some(d => d.rule === 'macro.include'));
  const inc = lint('@#include "decl.mod"\nmodel;\ny = e;\nend;\n', { readFile: (n) => (n === 'decl.mod' ? 'var y; varexo e;\n' : null) });
  assert.deepEqual(inc.filter(d => d.severity === 'error').map(d => d.rule), []);
});
test('slips: unused, no value, no variance, never at t, a shock with a lead', () => {
  const t = 'var y z k; varexo e u; parameters a b c;\na = 1;\nmodel;\ny = a*b*e(+1) + k(-1);\nk = y(-1);\nz(+1) = y;\nend;\nstoch_simul(order=1) y;\n';
  const r = R(t);
  for (const x of ['unused', 'param.novalue', 'shock.novariance', 'endo.nodate', 'exo.lead']) assert.ok(r.includes(x), x + ' missing in ' + r.join(', '));
});
test('steady_state_model: a variable left out, one used before it is set', () => {
  const t = 'var y c k; varexo e; parameters a;\na = 1;\nmodel;\ny = c + k; c = a*y(-1) + e; k = c;\nend;\nsteady_state_model;\ny = c + 1;\nc = 1;\nend;\n';
  const r = R(t); assert.ok(r.includes('ssm.missing')); assert.ok(r.includes('ssm.order'));
});
test('a ; inside the model is never swallowed by an unclosed bracket', () => {
  const t = 'var y c; varexo e;\nmodel;\ny = (c + e;\nc = e;\nend;\n';
  const r = R(t); assert.ok(r.includes('bracket.unbalanced')); assert.ok(!r.includes('count.mismatch'), r.join(','));
});
test('switching a check off', () => assert.ok(!lint(CAP, { off: new Set(['decl.case']) }).some(d => d.rule === 'decl.case')));
test('autocomplete context: which block, start of a statement', () => {
  const t = 'var y; varexo e;\nmodel;\ny = e;\n'; assert.equal(L.contextAt(t, t.length).block, 'model'); assert.equal(L.contextAt(t, t.length).atStart, true);
  const u = 'var y; varexo e;\nmodel;\ny = e;\nend;\nsto'; const c = L.contextAt(u, u.length); assert.equal(c.block, null); assert.equal(c.atStart, true);
});

console.log('descriptions, numbers and blocks');
const DESC = `// Small model
var
C           // consumption									1
Y           // output									2
K           % capital stock 4
;
varexo E;   // technology shock
parameters ALPHA BETTA;

// ---- Calibration ----
ALPHA = 0.3;
BETTA = 0.99;

model;
  // Euler equation
  C = BETTA*C(+1);
  Y = ALPHA*K(-1) + E; // production
  [name='Capital'] K = Y - C;
end;

shocks; var E; stderr 0.01; end;
steady;
stoch_simul(order=1) Y C;
`;
test('a comment on a declared name is its description; each kind is counted in declaration order', () => {
  const r = L.lintMod(DESC), C = r.symbols.get('C'), E = r.symbols.get('E');
  assert.deepEqual([C.desc, C.number, C.of, C.kindWord, C.eqs], ['consumption', 1, 3, 'variable', 2]);
  assert.deepEqual([E.desc, E.number, E.kindWord], ['technology shock', 1, 'shock']);
  assert.equal(r.symbols.get('K').desc, 'capital stock');
  assert.deepEqual(r.labels.map(l => l.text), ['variable 1', 'variable 2', 'variable 3', 'shock 1']);
});
test('a typed number that does not match is a note, with "Change to 3"', () => {
  const r = L.lintMod(DESC), d = r.diagnostics.filter(x => x.rule === 'desc.number');
  assert.equal(d.length, 1); assert.equal(d[0].severity, 'info'); assert.equal(at(DESC, d[0]), '4');
  assert.ok(!L.lintMod(apply(DESC, d[0].fixes[0])).diagnostics.some(x => x.rule === 'desc.number'));
});
test('equations are numbered in model order, with the name from a tag, a comment after or a comment line above', () => {
  assert.deepEqual(L.lintMod(DESC).equations.map(e => `${e.n}:${e.desc}`), ['1:Euler equation', '2:production', '3:Capital']);
});
test('blocks: declarations, parameter values, model, shocks, commands, with titles from the comment above and checks', () => {
  const s = L.lintMod(DESC).sections;
  assert.deepEqual(s.map(x => `${x.label}|${x.title || ''}|${x.summary}`), ['Declarations|Small model|3 variables · 1 shock · 2 parameters', 'Parameter values|Calibration|every parameter has a value', 'model||3 equations · 3 variables in var', 'shocks||1 of 1 shock with a variance', 'Commands||steady · stoch_simul']);
  assert.ok(s.every((x, i) => !i || x.from > s[i - 1].to), 'cards do not overlap');
  const bad = L.lintMod(DESC.replace('  [name=', '  Y = C\n  [name='));
  assert.ok(bad.sections.find(x => x.label === 'model').errors > 0, 'a card counts the errors inside it');
});
test('"Make these Dynare labels": comments become long_name, the number stays in the comment', () => {
  const r = L.lintMod(DESC); let t = DESC; for (const c of [...L.commentsToLongNames(DESC, r)].sort((a, b) => b.from - a.from)) t = t.slice(0, c.from) + c.insert + t.slice(c.to);
  assert.match(t, /C \(long_name='consumption'\)\s+\/\/ 1\n/); assert.match(t, /varexo E \(long_name='technology shock'\);\n/);
  const r2 = L.lintMod(t); assert.equal(r2.symbols.get('C').desc, 'consumption'); assert.deepEqual(r2.diagnostics.filter(d => d.severity === 'error').map(d => d.rule), []);
});

test('columns: each line of the file read as a row (declarations, values, equations, initval, shocks, estimated_params)', () => {
  const T = DESC.replace('BETTA = 0.99;\n', 'BETTA = 0.99;\n').replace('end;\n\nshocks;', 'end;\n\ninitval;\n  C = 1; Y = 1;\nend;\n\nshocks;\n  var E; stderr 0.01;\nend;\n\nestimated_params;\n  ALPHA, beta_pdf, 0.3, 0.05;\n  stderr E, 0.01, 0, 1, inv_gamma_pdf, 0.01, 2;\nend;\n\nshocks;');
  const r = L.lintMod(T), rows = r.rows, line = (x) => T.slice(x.from, x.to).trim();
  const find = (txt) => rows.find(x => line(x) === txt);
  assert.deepEqual(find('C           // consumption\t\t\t\t\t\t\t\t\t1') && find('C           // consumption\t\t\t\t\t\t\t\t\t1').items, ['C']);
  assert.equal(find('var').kw, 'var'); assert.deepEqual(find('parameters ALPHA BETTA;').items, ['ALPHA', 'BETTA']);
  assert.deepEqual(find('ALPHA = 0.3;').items.map(i => i.value), ['0.3']);
  assert.equal(find('model;').type, 'head'); assert.equal(find('// Euler equation').type, 'faint', 'a comment that names the next equation is quiet');
  const e2 = rows.filter(x => x.type === 'eq' && x.n === 2); assert.equal(e2.length, 1); assert.equal(e2[0].name, 'production');
  assert.deepEqual(find('C = 1; Y = 1;').items.map(i => `${i.name}=${i.value}`), ['C=1', 'Y=1']);
  assert.deepEqual(find('var E; stderr 0.01;').items[0], { names: ['E'], corr: false, variance: null, std: '0.01' });
  const est = find('stderr E, 0.01, 0, 1, inv_gamma_pdf, 0.01, 2;'); assert.deepEqual([est.name, est.prior, est.mean, est.std, est.start, est.bounds], ['stderr E', 'inv_gamma', '0.01', '2', '0.01', '0 … 1']);
  assert.ok(!rows.some(x => /stoch_simul/.test(line(x))), 'commands stay as code');
  assert.ok(!L.lintMod('@#define n = 2\nvar y; varexo e;\nmodel;\ny = e;\nend;\n').rows.some(x => /@/.test(x)), 'macro lines stay as code');
});
const HEAD = `// =========================================================================
// Standard New Keynesian
// Wholesale (intermediate-good) producers: perfectly competitive
// Retailers (final-good producers): monopolistically competitive, Calvo pricing
// Author: A. Researcher
// University: Some University
//any other useful info =========================================================================
var y; varexo e;
model;
y = e;
end;
`;
test('the title section: title, description lines and fields; not part of the first card', () => {
  const r = L.lintMod(HEAD), h = r.header;
  assert.equal(h.title, 'Standard New Keynesian'); assert.equal(HEAD.slice(h.titleFrom, h.titleFrom + h.title.length), h.title);
  assert.deepEqual(h.desc.map(d => d.text), ['Wholesale (intermediate-good) producers: perfectly competitive', 'Retailers (final-good producers): monopolistically competitive, Calvo pricing', 'any other useful info']);
  assert.deepEqual(h.fields.map(f => `${f.key}=${f.value}`), ['Author=A. Researcher', 'University=Some University']);
  assert.ok(r.sections[0].from > h.to && !r.sections[0].title, 'the first card starts after it');
  assert.equal(r.outline[0].label, 'Standard New Keynesian');
  assert.equal(L.parseHeader('// just a comment\nvar y;\n'), null);
  assert.equal(L.parseHeader('// =====================\n// Standard New Keynesian\n\n// Author: me\n// =====================\nvar y;\n').fields[0].value, 'me', 'a blank line inside');
  assert.equal(L.parseHeader('%%%%%%%%%%%%%%%%%%%%\n% Standard New Keynesian\n%%%%%%%%%%%%%%%%%%%%\nvar y;\n').title, 'Standard New Keynesian', '%%%% rules');
  assert.equal(L.parseHeader('//////////////////////\n// A model\n//////////////////////\n').title, 'A model', '//// rules');
  assert.equal(L.parseHeader('// ==\n// A\n// ==\n'), null, 'too short to be a rule');
  const loose = L.parseHeader('// ==========\n// A model\n// Hussein Alanbagi\n// University of Baghdad\n// Supervised by Prof. B. Adviser\n// Supervisors - Dr C and Dr D\n// ==========\n');
  assert.deepEqual(loose.fields.map(f => `${f.key}=${f.value}`), ['University=University of Baghdad', 'Supervisor=Prof. B. Adviser', 'Supervisor=Dr C and Dr D'], 'without colons: a university line, Supervised by …');
  assert.deepEqual(loose.desc.map(d => d.text), ['Hussein Alanbagi']);
  const tpl = L.headerTemplate(new Date(2026, 11, 7)); assert.match(tpl, /Date: 7th December 2026/); assert.equal(L.parseHeader(tpl + 'var y;\n').title, 'Title of the model');
});
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
