// Fast drop-in for makefun-diff 1.0.0 (v2).
// Same answers, byte for byte: same line splitting, same prefix/suffix trim,
// same Myers greedy search (deletion wins ties, no edge pruning, full snake),
// same patch format. Speed comes from:
//  - lines interned to integer ids from the split content plus a newline flag,
//    so the `content + "\n"` string for a line is never built (patch lines are
//    reconstructed lazily, only for the lines a hunk actually prints);
//  - Myers on Int32Arrays with no per-path object allocation, one compact V
//    snapshot per edit distance (x stored as x+1, so a fresh zero-filled row
//    already means "unreachable" and no fill pass is needed);
//  - backtracking that replays the exact forward choices (same tie-break and
//    same end-of-text availability checks), so the edit script is identical.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const CONTEXT = 3;

/**
 * Split a text after every "\n" without building line strings.
 * Returns { parts, count, bare }: parts is text.split("\n"); there are
 * `count` lines; the last line is bare (no "\n") iff `bare` is true.
 * A line's identity is (content, has-newline), which is exactly what the
 * reference's line strings (content + "\n", or bare content) compare as.
 */
function splitLines(text) {
  const parts = text.split('\n');
  let count = parts.length;
  let bare = false;
  if (count > 0 && parts[count - 1] === '') count--;
  else if (count > 0) bare = true;
  return { parts, count, bare };
}

/**
 * Myers edit ops for interned id arrays a (len n) into b (len m).
 * Returns ops as a flat array of KEEP/DELETE/INSERT, in forward order.
 * Faithful to the reference: for d = 0,1,2,... and k = -d..d step 2, the
 * furthest x on diagonal k is max(deletion from k-1, insertion from k+1),
 * deletion winning ties; a candidate past either text's end is not taken;
 * from the chosen point the snake follows equal lines as far as it goes.
 */
function myersOps(a, n, b, m) {
  if (n === 0) {
    const ops = new Array(m);
    for (let i = 0; i < m; i++) ops[i] = INSERT;
    return ops;
  }
  if (m === 0) {
    const ops = new Array(n);
    for (let i = 0; i < n; i++) ops[i] = DELETE;
    return ops;
  }
  // V snapshots, one small Int32Array per d: vs[d] has d+1 entries, index
  // (k + d) / 2. Entry value is x + 1 (x = old lines consumed); 0 (the
  // zero-fill of a fresh typed array) means "unreachable diagonal", so no
  // per-row fill is needed. Per-row arrays measured faster than one flat
  // table in this loop (hot small rows stay cache-friendly).
  const vs = [];
  let x = 0;
  while (x < n && x < m && a[x] === b[x]) x++;
  const v0 = new Int32Array(1);
  v0[0] = x + 1;
  vs.push(v0);
  let D = 0;
  if (x >= n && x >= m) {
    const ops = new Array(x);
    for (let i = 0; i < x; i++) ops[i] = KEEP;
    return ops;
  }
  const maxEdit = n + m;
  outer: for (let d = 1; d <= maxEdit; d++) {
    const prev = vs[d - 1];
    const cur = new Int32Array(d + 1);
    for (let ki = 0; ki <= d; ki++) {
      const k = ki * 2 - d;
      // Deletion candidate from diagonal k-1 at d-1: x = xPrev + 1 = pv.
      let xDel = -1;
      if (ki > 0) {
        const pv = prev[ki - 1];
        if (pv > 0 && pv <= n) xDel = pv;
      }
      // Insertion candidate from diagonal k+1 at d-1: x = xPrev = pv - 1.
      let xIns = -1;
      if (ki < d) {
        const pv = prev[ki];
        if (pv > 0 && pv - k - 2 < m) xIns = pv - 1;
      }
      if (xDel < 0 && xIns < 0) continue;
      // Deletion wins ties, exactly as the reference.
      let xs = xDel >= xIns ? xDel : xIns;
      let y = xs - k;
      while (xs < n && y < m && a[xs] === b[y]) { xs++; y++; }
      cur[ki] = xs + 1;
      if (xs >= n && y >= m) { vs.push(cur); D = d; break outer; }
    }
    vs.push(cur);
  }
  // Backtrack from (n, m) at distance D, replaying the same choices.
  const rev = [];
  x = n;
  let y = m;
  for (let d = D; d > 0; d--) {
    const k = x - y;
    const prev = vs[d - 1];
    const ki = (k + d) >> 1; // index of diagonal k in the d-row
    let xDel = -1;
    if (ki > 0) {
      const pv = prev[ki - 1];
      if (pv > 0 && pv <= n) xDel = pv;
    }
    let xIns = -1;
    if (ki < d) {
      const pv = prev[ki];
      if (pv > 0 && pv - k - 2 < m) xIns = pv - 1;
    }
    const isDel = xDel >= xIns;
    const xs = isDel ? xDel : xIns;
    for (let i = x - 1; i >= xs; i--) rev.push(KEEP);
    if (isDel) { rev.push(DELETE); x = xs - 1; y = xs - k; }
    else { rev.push(INSERT); x = xs; y = xs - k - 1; }
  }
  for (let i = x - 1; i >= 0; i--) rev.push(KEEP);
  rev.reverse();
  return rev;
}

/** Coalesce ops into runs [{kind, count}] using the reference's op codes. */
function runsOf(ops) {
  const runs = [];
  for (let i = 0; i < ops.length; i++) {
    const kind = ops[i] === KEEP ? '=' : ops[i] === DELETE ? '-' : '+';
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count++;
    else runs.push({ kind, count: 1 });
  }
  return runs;
}

/** A line as the patch writes it: op + line, a newline, and "%" if bare. */
function written(op, parts, i, bare, count) {
  return bare && i === count - 1 ? op + parts[i] + '\n%\n' : op + parts[i] + '\n';
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const A = splitLines(input.old);
  const B = splitLines(input.new);
  const aParts = A.parts;
  const bParts = B.parts;
  const n = A.count;
  const m = B.count;

  // Intern lines to ids (one Map for both texts, so equal lines share an id).
  // id = base * 2 + (has-newline ? 1 : 0); only the last line can be bare.
  const ids = new Map();
  const ai = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let base = ids.get(aParts[i]);
    if (base === undefined) { base = ids.size; ids.set(aParts[i], base); }
    ai[i] = base * 2 + ((A.bare && i === n - 1) ? 0 : 1);
  }
  const bi = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    let base = ids.get(bParts[i]);
    if (base === undefined) { base = ids.size; ids.set(bParts[i], base); }
    bi[i] = base * 2 + ((B.bare && i === m - 1) ? 0 : 1);
  }

  // Common prefix, then common suffix of what is left (reference order).
  let prefix = 0;
  while (prefix < n && prefix < m && ai[prefix] === bi[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ai[n - 1 - suffix] === bi[m - 1 - suffix]) suffix++;

  const ops = myersOps(
    ai.subarray(prefix, n - suffix), n - prefix - suffix,
    bi.subarray(prefix, m - suffix), m - prefix - suffix,
  );
  const runs = [];
  if (prefix > 0) runs.push({ kind: '=', count: prefix });
  runs.push(...runsOf(ops));
  if (suffix > 0) runs.push({ kind: '=', count: suffix });

  // Change runs: consecutive deletions/insertions between kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === '=') { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === '-') { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }

  // Hunks: change runs at most 2*CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aParts, at, A.bare, n));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aParts, c.o + i, A.bare, n));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bParts, c.p + i, B.bare, m));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aParts, at, A.bare, n));
  }
  return out.join('');
}
