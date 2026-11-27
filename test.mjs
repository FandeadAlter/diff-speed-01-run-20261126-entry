// Correctness + benchmark harness for the diff-speed entry.
// Compares solve.js run() against the reference makefun-diff 1.0.0 on:
//  (a) the kit practice set (4 large cases), (b) hand-built edge cases,
//  (c) seeded random/adversarial small cases. Then benchmarks both on the
//  practice set. Usage: node test.mjs [--bench-only] [--cases N]
import { readFileSync } from 'node:fs';
import { run } from './solve.js';
import { diffPatch } from '../diff-speed-01-run-20261126-kit/diff-speed-01-run-20261126-kit/baselines/makefun-diff/vendor/makefun-diff/index.js';

const KIT = new URL('../diff-speed-01-run-20261126-kit/diff-speed-01-run-20261126-kit/', import.meta.url).pathname;
let total = 0, mismatches = 0;
function check(name, input) {
  total++;
  let ref, mine;
  try { ref = diffPatch(input); } catch (e) { console.log('REF THREW', name, e.message); mismatches++; return; }
  try { mine = run(input); } catch (e) { console.log('MINE THREW', name, e.message); mismatches++; return; }
  if (ref !== mine) {
    mismatches++;
    console.log('MISMATCH', name, 'ref len', ref.length, 'mine len', mine.length);
    for (let i = 0; i < Math.min(ref.length, mine.length); i++) {
      if (ref[i] !== mine[i]) { console.log('  first diff at', i, JSON.stringify(ref.slice(Math.max(0, i - 80), i + 80)), 'VS', JSON.stringify(mine.slice(Math.max(0, i - 80), i + 80))); break; }
    }
  }
}

// (b) hand-built edge cases
const edges = [
  ['empty-empty', { old: '', new: '' }],
  ['empty-one-line', { old: '', new: 'hello\n' }],
  ['one-line-empty', { old: 'hello\n', new: '' }],
  ['identical', { old: 'a\nb\nc\n', new: 'a\nb\nc\n' }],
  ['identical-no-trailing-nl', { old: 'a\nb', new: 'a\nb' }],
  ['single-nl', { old: '\n', new: '\n' }],
  ['single-nl-vs-empty', { old: '\n', new: '' }],
  ['one-line-change', { old: 'a\nb\nc\n', new: 'a\nX\nc\n' }],
  ['bare-last-line-change', { old: 'a\nb', new: 'a\nc' }],
  ['bare-vs-nl-last-line', { old: 'a\nb', new: 'a\nb\n' }],
  ['nl-vs-bare-last-line', { old: 'a\nb\n', new: 'a\nb' }],
  ['cr-in-lines', { old: 'a\r\nb\r\nc\r\n', new: 'a\nb\r\nc\n' }],
  ['cr-only-lines', { old: 'a\rb\n', new: 'a\rb\nc\n' }],
  ['unicode', { old: 'héllo 🌍\nünïcode\n', new: 'héllo 🌎\nünïcode\nx\n' }],
  ['all-delete', { old: 'a\nb\nc\nd\ne\n', new: '' }],
  ['all-insert', { old: '', new: 'a\nb\nc\nd\ne\n' }],
  ['swap-adjacent', { old: 'a\nb\nc\nd\n', new: 'a\nc\nb\nd\n' }],
  ['move-block', { old: '1\n2\n3\n4\n5\n6\n7\n8\n', new: '1\n5\n6\n7\n2\n3\n4\n8\n' }],
  ['repeated-runs', { old: '}\n'.repeat(20) + 'x\n', new: '}\n'.repeat(17) + 'x\n' }],
  ['repeated-runs-grow', { old: '}\n'.repeat(5) + 'x\n', new: '}\n'.repeat(9) + 'x\n' }],
  ['blank-lines', { old: '\n\n\n', new: '\n\n' }],
  ['only-blank-diff', { old: 'a\n\n\nb\n', new: 'a\n\nb\n' }],
  ['long-identical', { old: 'same\n'.repeat(500), new: 'same\n'.repeat(500) }],
  ['long-one-change', { old: 'same\n'.repeat(500), new: 'same\n'.repeat(250) + 'DIFF\n' + 'same\n'.repeat(249) }],
  ['hunk-merge-6-apart', { old: 'k\n'.repeat(3) + 'A\n' + 'k\n'.repeat(6) + 'B\n' + 'k\n'.repeat(3), new: 'k\n'.repeat(3) + 'a\n' + 'k\n'.repeat(6) + 'b\n' + 'k\n'.repeat(3) }],
  ['hunk-split-7-apart', { old: 'k\n'.repeat(3) + 'A\n' + 'k\n'.repeat(7) + 'B\n' + 'k\n'.repeat(3), new: 'k\n'.repeat(3) + 'a\n' + 'k\n'.repeat(7) + 'b\n' + 'k\n'.repeat(3) }],
  ['tie-del-vs-ins', { old: 'x\ny\n', new: 'y\nx\n' }],
  ['tie-repeated', { old: 'a\na\na\nb\n', new: 'a\nb\n' }],
  ['empty-lines-mixed', { old: '\n\na\n\n', new: '\na\n\n\n' }],
];
for (const [name, input] of edges) check('edge:' + name, input);

// (c) seeded random / adversarial cases
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const vocab = ['', '}', '  }', 'end', 'a', 'b', 'c', 'foo;', 'bar {', 'x', 'y', 'return;', 'é', 'a\rb', '  indented', '\t tab'];
function randText(rng, nlines, opts = {}) {
  const lines = [];
  for (let i = 0; i < nlines; i++) {
    let l;
    const r = rng();
    if (r < 0.35) l = vocab[Math.floor(rng() * vocab.length)];
    else if (r < 0.45) l = 'w' + Math.floor(rng() * 5);
    else l = 'line' + Math.floor(rng() * 20) + (rng() < 0.3 ? ';' : '');
    lines.push(l);
  }
  let t = lines.join('\n');
  if (lines.length && !opts.bare) t += '\n';
  if (opts.crlf) t = t.replace(/\n/g, '\r\n');
  return t;
}
function mutate(rng, text) {
  const lines = text.split('\n');
  const hasTrailing = text.endsWith('\n');
  const body = hasTrailing ? lines.slice(0, -1) : lines;
  const out = body.slice();
  const nops = 1 + Math.floor(rng() * 12);
  for (let k = 0; k < nops; k++) {
    const op = rng();
    const at = Math.floor(rng() * (out.length + 1));
    if (op < 0.3 && out.length) out.splice(at % out.length, 1, 'NEW' + Math.floor(rng() * 9));
    else if (op < 0.5 && out.length) out.splice(at % out.length, 1 + Math.floor(rng() * 3));
    else if (op < 0.7) out.splice(at, 0, 'INS' + Math.floor(rng() * 9));
    else if (op < 0.8 && out.length > 2) { const a = Math.floor(rng() * (out.length - 1)); const t = out[a]; out[a] = out[a + 1]; out[a + 1] = t; }
    else if (op < 0.9 && out.length > 5) { const len = 2 + Math.floor(rng() * 4); const from = Math.floor(rng() * (out.length - len)); const blk = out.splice(from, len); out.splice(Math.floor(rng() * (out.length + 1)), 0, ...blk); }
    else if (out.length) { const a = Math.floor(rng() * out.length); out.splice(a, 0, out[a]); }
  }
  let t = out.join('\n');
  if (out.length && rng() < 0.8) t += '\n';
  return t;
}
const N_RANDOM = Number(process.env.RANDOM_CASES ?? 600);
for (let i = 0; i < N_RANDOM; i++) {
  const rng = mulberry32(1000 + i);
  const nlines = [0, 1, 2, 3, 5, 10, 30, 80, 200][i % 9];
  const old = randText(rng, nlines, { bare: rng() < 0.3, crlf: rng() < 0.15 });
  const neu = rng() < 0.15 ? old : mutate(rng, old);
  check('rand:' + i, { old, new: neu });
}
console.log(`correctness: ${total - mismatches}/${total} identical, ${mismatches} mismatches`);

// (a) practice set + benchmark
const cases = JSON.parse(readFileSync(KIT + 'practice/input/cases.json', 'utf8'));
const expected = JSON.parse(readFileSync(KIT + 'practice/reference/expected.json', 'utf8')).cases.map((c) => c.output);
function timeIt(fn, rounds) {
  const times = [];
  for (let r = 0; r < rounds; r++) {
    const t0 = process.hrtime.bigint();
    for (const c of cases) fn(c.input);
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  return times;
}
let practiceOk = 0;
for (let i = 0; i < cases.length; i++) {
  const mine = run(cases[i].input);
  if (mine === expected[i]) practiceOk++;
  else console.log('PRACTICE MISMATCH', cases[i].id);
}
console.log(`practice: ${practiceOk}/${cases.length} identical to reference`);
if (process.argv.includes('--bench')) {
  timeIt(run, 1); // warmup
  const mineTimes = timeIt(run, 5);
  const refTimes = timeIt(diffPatch, 3);
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  console.log(`benchmark (4 practice cases, ms): mine ${mineTimes.map((t) => t.toFixed(0)).join(', ')} avg ${avg(mineTimes).toFixed(0)}`);
  console.log(`benchmark (4 practice cases, ms): ref  ${refTimes.map((t) => t.toFixed(0)).join(', ')} avg ${avg(refTimes).toFixed(0)}`);
  console.log(`speedup: ${(avg(refTimes) / avg(mineTimes)).toFixed(2)}x`);
}
if (mismatches > 0 || practiceOk !== cases.length) process.exit(1);
