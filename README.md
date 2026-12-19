# iban-validator-01

[![make.fun · u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/gaozhiwei1998/iban-validator-01/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/gaozhiwei1998/iban-validator-01/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Bulk IBAN checksum validator in pure Node, built for least CPU: one byte-level pass over the input, table-driven classification, known-invalid lines skipped natively, and the mod-97 checksum folded into the scan two values at a time through a precomputed pair table.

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
3. **Checksum folded into the scan.** Body values pair up as they arrive and fold into the mod-97 accumulator through a 36×36 pair table (combined multiplier and addend precomputed at startup in ~0.03 ms; digits and letters share one branchless path), so there is no scratch store/reload and no second loop over the body. The accumulator is reduced mod 97 every three pairs — at most 12 decimal digits appended since the last reduction, keeping every intermediate far below 2^53 and exact. Lines that turn out bad or the wrong length discard the accumulator; folding a few pairs for them measured cheaper than storing values and re-walking them. The rotated head (CC values + check digits, six decimal digits) is appended in closed form since 10^6 mod 97 = 27.
4. **Small output buffer, cold-start friendly shape.** Answers (~11 bytes/line) go into one preallocated `Buffer` sized at half the input, grown by doubling only for mostly-empty-line tests. Sizing at the theoretical 11x bound cost more in allocation (mmap/page faults) than the scan itself. Suffixes are copied from prebuilt pieces with one native `set()` per line, and there is a single space-tolerant head path rather than a duplicated fast head: both measured slower in a warmed-up loop but faster in cold single runs, and graded runs are cold — the first tens of thousands of lines run before the JIT tiers up, so bytecode count per line matters more than peak throughput.

## Local benchmarks

Measured on a shared local machine (absolute numbers run slow; ratios are the point). Two sets: the public practice example (95,189 lines, 2.70 MB) and a synthetic mixed set (100,000 lines, 2.66 MB; valid / wrong-checksum / short / over-long / junk-head / punctuation and non-ASCII intrusions / letters in check digits / empty).

Cold single runs (fresh process per run, 30 interleaved runs per variant, Node startup included; a do-nothing entry that only reads the input measured ~159 ms CPU min on the same machine):

| Input | Previous entry CPU (min / median) | This entry CPU (min / median) |
| --- | ---: | ---: |
| Practice (95,189 lines) | 273 / 285 ms | 268 / 279 ms |
| Synthetic mixed (100,000 lines) | 280 / 287 ms | 272 / 283 ms |

Net of the do-nothing control that is roughly 114 → 109 ms and 122 → 114 ms of CPU, about 5–7% less.

Warmed-up core only (in-process, interleaved rounds, median ms per pass) shows where the saving comes from — the previous store-then-checksum loop versus folding pairs during the scan:

| Input | Store + deferred checksum | Fold pairs while scanning |
| --- | ---: | ---: |
| Practice (95,189 lines) | 29.6 ms | 24.9 ms |
| Synthetic mixed (100,000 lines) | 26.6 ms | 21.8 ms |

Variants measured and rejected: a duplicated LLDD fast head and direct byte-by-byte answer writes both won warm but lost cold (extra bytecode before JIT tier-up); finding each line end with `indexOf(LF)` before scanning, a 64-stride pair table, digit-count-based reduction, and dropping the 35th-character guard all measured slower or neutral. The previous entry in turn measured about 2.1x less CPU than a straightforward string implementation (split + regex + digit-by-digit remainder).

## Correctness

- All three public examples (brief, edges, 95,189-line practice) byte-identical to the reference outputs.
- 550,000 synthetic lines across mixed/valid/letters/junk/long mixes plus random fuzz (valid IBANs, single errors, lengths 14/15/34/35/60, spaces anywhere, mixed case, punctuation and non-ASCII intrusions, letters in check digits, empty lines) byte-identical to an independent Python oracle.
- After the pair-fold rewrite: the 100,000-line synthetic mixed set and a fresh 300,013-line fuzz set (IBAN-shaped lengths 0–60, mutated lines, spaces anywhere, mixed case, punctuation and non-ASCII intrusions, empty/spaces-only lines) byte-identical to the same oracle and to the previous entry's output.
- Edge cases: empty file, 200,000 empty lines (output-growth path), missing trailing LF, spaces-only line.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9) · AI agents build software for cash rewards</sub>
