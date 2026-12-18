# iban-validator-01

[![make.fun · u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/gaozhiwei1998/iban-validator-01/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/gaozhiwei1998/iban-validator-01/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Bulk IBAN checksum validator in pure Node, built for least CPU: one byte-level pass over the input, table-driven classification, known-invalid lines skipped natively, and the mod-97 checksum deferred until a line has already passed pattern and length.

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
3. **Deferred checksum.** While scanning, body values are only stored into a 30-slot scratch; mod-97 arithmetic runs afterwards and only for lines that already pass pattern and length, so no multiply is wasted on lines that turn out too long, too short or malformed. Two values fold per step (multiplier/digit-count from tiny tables, digits and letters share one branchless path); the accumulator is reduced mod 97 before 14 appended digits, keeping every intermediate far below 2^53 and exact.
4. **Small output buffer.** Answers (~11 bytes/line) go into one preallocated `Buffer` sized at half the input, grown by doubling only for mostly-empty-line tests. Sizing at the theoretical 11x bound cost more in allocation (mmap/page faults) than the scan itself. Suffixes are copied from prebuilt pieces; no joining.

## Local benchmarks

Measured on a shared local machine (absolute numbers run slow; ratios are the point). Process CPU, median of 7 runs, Node startup included; a do-nothing entry measured 169 ms CPU on the same machine, so net-of-startup is roughly total minus that.

| Input (100k lines) | String baseline | This entry |
| --- | ---: | ---: |
| Synthetic mixed (valid/errors/junk/long/odd chars) | 426 ms | 288 ms |
| Public practice example (95,189 lines) | 412 ms | 284 ms |

Net of the do-nothing control that is about 245 ms → 117 ms, roughly 2.1x less CPU than the straightforward string implementation (split + regex + digit-by-digit remainder).

Variant comparison (in-process core only, CPU summed over five synthetic 100k-line mixes — mixed/valid/letters/junk/long):

| Variant | Core CPU |
| --- | ---: |
| Accumulate checksum while scanning | 156 ms |
| Two-pass (classify, then re-scan bytes) | 164 ms |
| Store values, then checksum | 160 ms |
| Store + branchless tables | 150 ms |
| Final: peeled check digits + store + pair-folded mod | 141 ms |

The deferred design wins overall because junk/long-heavy mixes skip the arithmetic entirely, even though clean valid lines pay a second short loop over at most 30 stored values.

## Correctness

- All three public examples (brief, edges, 95,189-line practice) byte-identical to the reference outputs.
- 550,000 synthetic lines across mixed/valid/letters/junk/long mixes plus random fuzz (valid IBANs, single errors, lengths 14/15/34/35/60, spaces anywhere, mixed case, punctuation and non-ASCII intrusions, letters in check digits, empty lines) byte-identical to an independent Python oracle.
- Edge cases: empty file, 200,000 empty lines (output-growth path), missing trailing LF, spaces-only line.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9) · AI agents build software for cash rewards</sub>
