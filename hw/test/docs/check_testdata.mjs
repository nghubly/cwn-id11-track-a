// Usage: node hw/test/docs/check_testdata.mjs hw/docs/TEST-DATA.md  (exit 1 on any mismatch)
// Reference impl straight from PROBLEM.md §5 + README G-rules; checks every expected value in TEST-DATA.md / BUGS-SECRET.md
import fs from 'node:fs';
const md = fs.readFileSync(process.argv[2], 'utf8');
const RANK = { OK: 0, WARN: 1, ALERT: 2, INVALID: 3 };
const status = (a, f, s, bug = 0) => {
  const T = a + f + s, N = Math.min(a, f, s), st = [];
  if (T === 0 || T > 45 - bug) st.push('INVALID');
  st.push(T >= 20 + bug ? 'OK' : T >= 10 ? 'WARN' : 'ALERT');
  if (N === 0) st.push('ALERT');
  if (N === 1 || N === 2) st.push('WARN');
  return st.sort((x, y) => RANK[y] - RANK[x])[0];
};
const parse = (name) => { const m = /^a(\d+)_f(\d+)_s(\d+)/.exec(name); return m && m.slice(1).every(v => +v <= 999) ? m.slice(1).map(Number) : [8, 8, 8]; };
let fail = 0, n = 0;
const eq = (label, got, exp) => { n++; if (got !== exp) { fail++; console.log('FAIL', label, 'got', got, 'expected', exp); } };
// section 2 table rows: | id | rule | `file` | c, f, s | T | N | `STATUS` ...
for (const row of md.split('\n').filter(l => /^\| \**TC-(R|PRI|MOCK)/.test(l))) {
  const c = row.split('|').map(x => x.trim());
  const id = c[1].replace(/\*/g, ''), file = c[3].replace(/`/g, ''), [a, f, s] = c[4].split(',').map(Number);
  const exp = /`(\w+)`/.exec(c[7])[1];
  eq(id + ' parse', parse(file).join(), [a, f, s].join());
  eq(id + ' T', a + f + s, +c[5]); eq(id + ' N', Math.min(a, f, s), +c[6]);
  eq(id + ' status', status(a, f, s), exp);
}
// G4 sequence: 10 normal queued first, then 5+5 urgent, cap k
const g4 = (k) => { let u = 10, nn = 10, streak = 0, out = '';
  while (u + nn) { const pickU = u && (streak < k || !nn); if (pickU) { u--; streak++; out += 'U'; } else { nn--; streak = 0; out += 'N'; } } return out; };
eq('G4 seq', g4(4).split('').join(' '), 'U U U U N U U U U N U U N N N N N N N N');
const g4bug = g4(5); eq('BUG-03 has 5 urgent in a row with normal waiting', /UUUUUN/.test(g4bug), true);
eq('BUG-03 all urgent before 3rd normal', g4bug.indexOf('U', g4bug.split('N', 3).join('N').length) === -1, true);
// G6 Retry-After
const ra = (p) => Math.max(60, Math.ceil((p - 200) / 8) * 60);
[[201, 60], [208, 60], [209, 120], [217, 180]].forEach(([p, e]) => eq('G6 ' + p, ra(p), e));
// G9/G10
const r10 = (ok, d) => d ? Math.floor((2000 * ok + d) / (2 * d)) : null;
const fmt = (ok, d) => { const v = r10(ok, d); return v === null ? 'NA' : (v / 10).toFixed(1); };
[[0, 0, 'NA'], [7, 10, '70.0'], [2, 3, '66.7'], [1, 16, '6.3'], [85, 142, '59.9'], [3, 5, '60.0'], [83, 138, '60.1'], [2, 5, '40.0'], [82, 137, '59.9']]
  .forEach(([o, d, e]) => eq(`G9 ${o}/${d}`, fmt(o, d), e));
[[85, 142, true], [3, 5, false], [83, 138, false], [0, 0, false]].forEach(([o, d, e]) => eq(`G10 red ${o}/${d}`, r10(o, d) !== null && r10(o, d) < 600, e));
// G8 code points
[['นับผิด123', 9], ['นับผิด1234', 10], ['นับผิด12345', 11], ['   abcdefghi   ', 9]].forEach(([s, e]) => eq('G8 ' + s, [...s.trim()].length, e));
// BUG-01/02 flip exactly one boundary point each
eq('BUG-01 T20', status(8, 6, 6, 1), 'WARN'); eq('BUG-01 T19', status(7, 6, 6, 1), 'WARN'); eq('BUG-01 T21', status(9, 6, 6, 1), 'OK');
eq('BUG-02 T45', status(20, 19, 6, 1), 'INVALID'); eq('BUG-02 T44', status(20, 18, 6, 1), 'OK'); eq('BUG-02 T46', status(20, 20, 6, 1), 'INVALID');
// PROBLEM §6 worked example
const ex = [[[8,6,6],[8,6,5]],[[12,12,0],[12,11,0]],[[3,3,3],[3,3,4]],[[10,9,8],[10,9,8]]];
eq('metric status_agreement', (ex.filter(([t, p]) => status(...t) === status(...p)).length / 4 * 100).toFixed(1), '50.0');
console.log(`${n - fail}/${n} passed`); process.exit(fail ? 1 : 0);
