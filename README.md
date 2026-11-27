[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/FandeadAlter/diff-speed-01-run-20261126-entry/rank.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/FandeadAlter/diff-speed-01-run-20261126-entry/reward.svg)](https://make.fun/c/diff-speed-01-run-20261126)

Built for the [make.fun bounty "Diff two texts faster, 27 November 2026"](https://make.fun/c/diff-speed-01-run-20261126) (diff-speed-01-run-20261126, $100).

# Diff at Full Speed

A faster drop-in replacement for makefun-diff 1.0.0. `solve.js` exports
`run(input)`, which returns byte-identical answers to the reference for every
`{ old, new }` input; `main.ts` is the harness driver (reads
`/input/cases.json`, writes `/output/answers.json`).

## Approach

Exactness first, then speed — the reference's rule is reproduced, not
approximated:

- **Lines:** a text is cut after every `\n` (a `\r` stays part of its line);
  a last line with no `\n` is a line too. Two lines are equal only when they
  are the same code units, newline or its absence included.
- **Edit script:** common prefix kept, then common suffix of what is left;
  between them Myers's greedy search — furthest x per diagonal, deletion
  winning ties, no edge-diagonal pruning, full snake after every step, first
  path to reach both ends wins.
- **Patch:** `makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I`, hunks
  with 3 kept lines of context, runs at most 6 kept lines apart merged, `%`
  after a bare last line, deletions before insertions inside a change run.

Speed comes from removing the reference's per-path object allocation:

- Lines are interned once to integer ids (one `Map` for both texts), so every
  comparison in the search is an `Int32Array` integer compare. Interning keys
  on the split content plus a newline flag, so the `content + "\n"` string for
  a line is never built; patch lines are reconstructed lazily, only for lines
  a hunk actually prints.
- Myers runs on `Int32Array` V snapshots — one small array per edit distance
  `d`, entry value `x + 1` (so a fresh zero-filled row already means
  "unreachable" and no fill pass is needed). No linked-list path objects.
- Backtracking replays the exact forward choices (same tie-break, same
  end-of-text availability checks) from the stored V snapshots, so the edit
  script — including which of several equally short scripts is picked — is
  identical to the reference's.

## How to run

```sh
# As the harness runs it (Node 22+):
MAKEFUN_INPUT_DIR=/path/to/input MAKEFUN_OUTPUT_DIR=/path/to/output node main.ts

# Correctness + benchmark suite (compares against makefun-diff 1.0.0):
node test.mjs --bench
```

No dependencies, no network at runtime, stdlib only (Node 22).

## Test / benchmark results

`node test.mjs --bench` (this machine, Node 24, shared CPU — timings noisy,
medians over repeated runs are the stable figure):

- Correctness: **629/629** random + hand-built edge cases byte-identical to
  makefun-diff 1.0.0 (empty texts, identical texts, one-line changes, bare
  last lines, `\r` in lines, unicode, swapped/moved blocks, grown/shrunk
  repeated runs, hunk merge/split boundaries, 600 seeded random mutations),
  **0 mismatches**.
- Practice set: **4/4** cases identical to the kit's reference outputs.
- End-to-end driver check: `main.ts` on the practice input writes
  `answers.json` matching all 4 reference outputs.
- Benchmark (4 practice cases, ~21k–31k lines each, ~1,750 deleted /
  ~2,050 inserted lines per case): median **~330 ms** vs reference median
  **~1,270 ms** — **~3.8x faster**. In-process average in the last run:
  346 ms vs 1,343 ms (3.88x).

Development notes (kept because they shaped the code): a flat single-array
V-table revision measured consistently slower than per-row snapshots and was
reverted; an in-process A/B that showed the same regression turned out to be
a GC-ordering artifact — separate-process medians are the honest comparison
and show the per-row version ahead.
