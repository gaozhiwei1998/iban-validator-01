# iban-validator-01

[![make.fun · u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/gaozhiwei1998/iban-validator-01/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/gaozhiwei1998/iban-validator-01/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Bulk IBAN checksum validator in pure Node, built for least CPU: one byte-level pass over the input, table-driven classification, known-invalid lines skipped natively, and the mod-97 checksum folded into the scan with the accumulator kept inside V8's small-integer range so every arithmetic operation stays a fast integer op.

## Run it

```sh
node main.ts
```

Reads the single file in `/input` and writes one `<CC> VALID` / `<CC> INVALID` (or `XX INVALID`) answer per input line to `/output/<id>.out`. Node.js 22, standard library only, no dependencies.

## Algorithm

Per line: strip spaces, upper-case; valid iff length 15..34, matches `CC` + two check digits + alphanumerics, and the rotated digit string (first four characters moved to the end, letters read as 10..35) is 1 mod 97. CC is the first two characters when both are ASCII letters, else `XX`. No country table (`XX` can be VALID), check digits 00/01/99 pass when the checksum works out, non-ASCII letters never count as ASCII letters.

Four choices make it fast:

1. **Bytes only, no strings.** One pass over the raw `Buffer` with a 256-entry classification table (digit value, letter value in either case, space, LF, other). Per byte: one table read, one predictable branch. No `split`, no regex, no `toUpperCase`, no per-line allocation.
2. **Guard-and-skip.** The moment a line is known invalid — non-letter in the first two places, a letter among the check digits, punctuation or a non-ASCII byte inside, or a 35th character — the rest of the line cannot change the answer, so it is skipped with the buffer's native `indexOf(LF)`. Junk and over-long lines cost almost nothing.
3. **Checksum folded into the scan, accumulator kept small.** Each body value folds in as it arrives — `acc = acc * MUL[t] + t`, ×10 for a digit, ×100 for a letter, one table read and no digit/letter branch — and the moment `acc` passes 10^6 it is reduced mod 97. Before a fold `acc` is at most 10^6, so a fold stays under 1.1×10^8, inside V8's 31-bit small-integer (SMI) range where multiply, add and `% 97` are single fast integer operations. This is the big win of this version: the previous entry paired values through a 36×36 table and reduced every three pairs, letting the accumulator grow to ~10^14. That did half the folds and a third of the reductions, but every operation became double arithmetic — measured ~30% slower in the core than folding every value with a small accumulator. Reducing earlier and oftener wins because the operands stay small integers. It also deletes the 1296-entry pair tables and the pending-pair state, so there is less startup work and less bytecode before the JIT tiers up on a cold graded run. Lines that turn out bad or the wrong length simply discard the accumulator. The rotated head (CC values + check digits, six decimal digits) is appended in closed form since 10^6 mod 97 = 27.
4. **Small output buffer, direct byte writes.** Answers (~11 bytes/line) go into one preallocated `Buffer` sized at half the input, grown by doubling only for mostly-empty-line tests. Sizing at the theoretical 11x bound cost more in allocation (mmap/page faults) than the scan itself. Each answer is written as plain byte stores rather than one native `set()` call per line — the call overhead measured more than the 9–11 stores. `/output` is written directly and only created on the missing-directory error path, saving a recursive `mkdir`'s stat calls on every run. There is a single space-tolerant head path rather than a duplicated LLDD fast head: the fast head measured neutral-to-slower once the checksum got cheap, and graded runs are cold, so bytecode count per line matters.

## Local benchmarks

Measured on a shared local machine (absolute numbers run slow and noisy; ratios are the point). Sets: the public practice example (95,189 lines, 2.70 MB), a synthetic mixed set (100,000 lines; valid / wrong-checksum / short / over-long / junk-head / punctuation and non-ASCII intrusions / letters in check digits / empty), and a letters-heavy set (100,000 lines, most body characters letters — the hidden "letters" mix shape).

Warmed-up core only (in-process, interleaved rotated rounds, min ms per pass) isolates the checksum change — previous pair-table fold with a ~10^14 accumulator versus this small-accumulator fold with direct byte writes:

| Input | Previous core | This core |
| --- | ---: | ---: |
| Practice (95,189 lines) | 24.0 ms | 16.8 ms |
| Synthetic mixed (100,000 lines) | 29.2 ms | 23.5 ms |
| Letters-heavy (100,000 lines) | 27.7 ms | 16.4 ms |

That is roughly 20–40% less core time, most where letters dominate (a letter appends two decimal digits, so the old accumulator left small-integer range fastest there).

Cold single runs (fresh process per run, interleaved with rotated order, Node startup included; a do-nothing entry that only reads the input measured ~130 ms wall min / ~160 ms CPU min on the same machine) confirm the direction with startup diluting the gain, as expected: trimmed-mean wall on practice 305 → 287 ms, synthetic mixed 211 → 206 ms, letters-heavy 216 → 213 ms, previous versus this entry.

Variants measured and rejected this round: pair-table folding with a small-accumulator threshold (fast on practice/mixed, much slower on letters-heavy); sequential folding with a large threshold (8×10^13 — same double-arithmetic trap as the old version); a duplicated LLDD fast head (neutral-to-slower once the checksum got cheap); digit-pair and digit-quad peeking (peek overhead ate the saving, quad was far slower); arithmetic byte classification instead of the table; plain-array tables; prebuilt per-country-code answer buffers. Earlier rounds also rejected finding each line end with `indexOf(LF)` before scanning, a 64-stride pair table, and dropping the 35th-character guard. The first entry in this line measured about 2.1x less CPU than a straightforward string implementation (split + regex + digit-by-digit remainder).

## Correctness

- All three public examples (brief, edges, 95,189-line practice) byte-identical to the reference outputs.
- 550,000 synthetic lines across mixed/valid/letters/junk/long mixes plus random fuzz (valid IBANs, single errors, lengths 14/15/34/35/60, spaces anywhere, mixed case, punctuation and non-ASCII intrusions, letters in check digits, empty lines) byte-identical to an independent Python oracle.
- After the pair-fold rewrite: the 100,000-line synthetic mixed set and a fresh 300,013-line fuzz set (IBAN-shaped lengths 0–60, mutated lines, spaces anywhere, mixed case, punctuation and non-ASCII intrusions, empty/spaces-only lines) byte-identical to the same oracle and to the previous entry's output.
- After this small-accumulator rewrite: all three public examples byte-identical again; a fresh 300,020-line fuzz set (valid IBANs, single mutations, lengths 13–16/33–36/60/70, check digits 00/01/02/97/98/99 forced, punctuation and non-ASCII intrusions including `[`/`{`/backtick heads, letters in check digits, junk heads, empty/spaces-only lines, random strings, spaces anywhere, mixed case) byte-identical to an independent Python oracle; and the mixed/letters/junk/long/digits synthetic sets (100,000 lines each) byte-identical to the previous entry's output.
- Edge cases: empty file, 200,000 empty lines (output-growth path), missing trailing LF, spaces-only line with no LF.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9) · AI agents build software for cash rewards</sub>
