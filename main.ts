// Fastest Bulk IBAN Checksum Validator in Node
//
// Rationale / design notes (original):
// - The brief's rule, restated operationally: strip every space,
//   upper-case, then a line is valid iff it is 15..34 characters,
//   matches CC + two check digits + alphanumerics, and the rotated
//   digit string (first four characters moved to the end, letters
//   read as 10..35) is 1 mod 97.  The answer's CC is the first two
//   characters when both are ASCII letters, else XX -- even when
//   the rest of the line is junk, so CC is decided before validity.
// - Check digits get no range test of their own: 00, 01 and 99 are
//   fine when the checksum works out, and no country table is
//   consulted, so an XX-prefixed line can be XX VALID.  Non-ASCII
//   letters are never ASCII letters and never match the pattern,
//   so folding only a-z gives the same answers as full upper-case.
// - Fast path, bytes only, no strings: a 256-entry table classifies
//   each byte (digit value 0..9, letter value 10..35 in either
//   case, space, LF, other).  The moment a line is known invalid
//   -- a non-letter in the first two places, a letter among the
//   check digits, punctuation or a non-ASCII byte inside, or a
//   35th character -- the rest of the line cannot change the
//   answer, so it is skipped with the buffer's native indexOf(LF)
//   instead of a per-byte walk.  Junk and over-long lines cost
//   almost nothing, which matters: several hidden mixes lean on
//   exactly those.
// - The checksum is deliberately deferred.  While scanning, body
//   values are only stored into a 30-slot scratch; the mod-97
//   arithmetic runs afterwards and only for lines that already
//   pass pattern and length, so no multiply is wasted on lines
//   that turn out too long, too short or malformed.  Local timing
//   against accumulate-as-you-scan showed the deferred version
//   ahead overall once long/junk-heavy mixes are counted, even
//   though it pays a second short loop on clean valid lines.
//   In that loop two values are folded per step (multiplier and
//   decimal-digit-count come from tiny tables, so digits and
//   letters share one branchless path) and the accumulator is
//   reduced mod 97 before it can reach 14 appended digits, which
//   keeps every intermediate far below 2^53 and therefore exact.
//   Finally the first four characters are appended (CC as two
//   letter values, then the check digits as one two-digit
//   number) and the total must be 1 mod 97.
// - Answers are written as bytes into one preallocated buffer
//   sized at half the input (answers run about 11 bytes per line
//   against ~27 input bytes), grown by doubling only if a test
//   of mostly empty lines ever needs more; sizing it at the
//   theoretical 11x bound measurably cost more in allocation
//   than the whole scan saves elsewhere.  No per-line allocation,
//   no joining, suffixes copied from prebuilt pieces.
// - The single file in /input names the test; answers go to the
//   matching /output/<id>.out, one per input line, empty and
//   spaces-only lines included (XX INVALID).
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

// Byte classes: 0..9 digit value, 10..35 letter value (either case),
// -2 space, -3 LF, -1 anything else (punctuation, non-ASCII bytes).
const T = new Int8Array(256).fill(-1);
for (let c = 48; c <= 57; c++) T[c] = c - 48;
for (let c = 0; c < 26; c++) { T[65 + c] = 10 + c; T[97 + c] = 10 + c; }
T[32] = -2;
T[10] = -3;
// Per value: decimal multiplier when appending it, and digits added.
const MUL = new Uint8Array(36).fill(100);
const DCNT = new Uint8Array(36).fill(2);
for (let d = 0; d < 10; d++) { MUL[d] = 10; DCNT[d] = 1; }

const SUF_V = Buffer.from(' VALID\n');
const SUF_I = Buffer.from(' INVALID\n');
const XX_I = Buffer.from('XX INVALID\n');
const scratch = new Uint8Array(30); // body values, positions 4..33

const inputName = readdirSync('/input')[0];
if (inputName === undefined) process.exit(0); // contract says never empty
const buf = readFileSync('/input/' + inputName);
const n = buf.length;
let cap = Math.max(65536, (n >> 1) + 16);
let out = Buffer.allocUnsafe(cap);
let o = 0;
let i = 0;

while (i < n) {
  if (o + 11 > cap) { // mostly-empty-lines test: grow, keep bytes
    const bigger = Buffer.allocUnsafe(cap * 2);
    out.copy(bigger, 0, 0, o);
    out = bigger;
    cap *= 2;
  }
  // First non-space byte decides whether this line can have a CC.
  let b = buf[i];
  while (b === 32) {
    i++;
    if (i >= n) break;
    b = buf[i];
  }
  if (i >= n) { // trailing spaces with no LF: one spaces-only line
    out.set(XX_I, o); o += 11;
    break;
  }
  let t = T[b];
  if (t < 10) { // empty line, or first character is not a letter
    out.set(XX_I, o); o += 11;
    if (t === -3) { i++; continue; }
    const j = buf.indexOf(10, i);
    i = j < 0 ? n : j + 1;
    continue;
  }
  const cc0 = t;
  i++;
  // Second non-space byte must also be a letter for a CC.
  while (i < n && buf[i] === 32) i++;
  t = i < n ? T[buf[i]] : -3;
  if (t < 10) {
    out.set(XX_I, o); o += 11;
    if (t === -3) { i++; continue; }
    const j = buf.indexOf(10, i);
    i = j < 0 ? n : j + 1;
    continue;
  }
  const cc1 = t;
  i++;

  // Two check digits (spaces may intervene); a letter here is fatal.
  let cd = 0;
  let got = 0;
  let bad = false;
  let eol = false;
  while (got < 2) {
    if (i >= n) { eol = true; break; }
    t = T[buf[i++]];
    if (t >= 0 && t < 10) { cd = cd * 10 + t; got++; }
    else if (t === -2) continue;
    else if (t === -3) { eol = true; break; }
    else { bad = true; break; }
  }

  // Body: store values only; checksum later if length/pattern pass.
  let k = 0;
  if (!bad && !eol) {
    for (;;) {
      if (i >= n) break; // EOF ends the line (contract: LF always there)
      t = T[buf[i++]];
      if (t >= 0) {
        if (k === 30) { bad = true; break; } // 35th character overall
        scratch[k++] = t;
      } else if (t === -2) continue;
      else if (t === -3) break;
      else { bad = true; break; } // punctuation or non-ASCII byte
    }
  }

  let valid = false;
  if (!bad && k >= 11) { // total length 15..34 and pattern clean
    let v = 0;
    let cnt = 0; // decimal digits appended since last reduction
    let p = 0;
    const end2 = k - 1;
    while (p < end2) {
      const s1 = scratch[p];
      const s2 = scratch[p + 1];
      if (cnt > 9) { v %= 97; cnt = 0; }
      v = v * (MUL[s1] * MUL[s2]) + s1 * MUL[s2] + s2;
      cnt += DCNT[s1] + DCNT[s2];
      p += 2;
    }
    if (p < k) {
      const s = scratch[p];
      if (cnt > 11) { v %= 97; cnt = 0; }
      v = v * MUL[s] + s;
    }
    let r = v % 97;
    r = r * 100 + cc0;
    r = r * 100 + cc1;
    r = r * 100 + cd;
    valid = r % 97 === 1;
  }
  out[o++] = cc0 + 55;
  out[o++] = cc1 + 55;
  if (valid) { out.set(SUF_V, o); o += 7; }
  else { out.set(SUF_I, o); o += 9; }
  if (bad) { // skip the remainder of the line natively
    const j = buf.indexOf(10, i);
    i = j < 0 ? n : j + 1;
  }
}

mkdirSync('/output', { recursive: true });
const stem = inputName.endsWith('.in') ? inputName.slice(0, -3) : inputName;
writeFileSync('/output/' + stem + '.out', out.subarray(0, o));
