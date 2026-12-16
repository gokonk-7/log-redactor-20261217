// Fastest Log Secret Redactor: Mask PII & Keys
//
// The brief is three JavaScript regex replacements applied to the whole
// text in order: keys, then emails, then cards. The email pattern is the
// expensive one as a regex: at every word character the engine consumes
// the local-part run, looks for '@', fails, and backtracks, so a 1.8 MB
// log spends ~70 ms in that one pass here. This entry keeps the key and
// card passes as regexes (a few ms each) and does the email pass by
// scanning for '@' with indexOf instead, expanding left over the
// local-part characters and right over the domain characters, then
// picking the rightmost dot that can end the match. That is exactly what
// the regex's leftmost match with greedy parts and backtracking picks:
//
// - The local part is the maximal run of [A-Za-z0-9._%+-] before the '@'
//   (bounded below by where the previous match ended, where a global
//   replace resumes), and it must be non-empty.
// - The domain is the maximal run of [A-Za-z0-9.-] after the '@'. The
//   regex backtracks that run from the right, so the winning dot is the
//   rightmost one with at least one domain character before it and at
//   least two letters right after it; the match ends after those
//   letters, even if more domain characters follow (a@b.co1 -> [EMAIL]1).
// - If an '@' cannot end a match, no match uses it: a shorter local part
//   would not change the domain, and any match using a later '@' starts
//   after this one because '@' is not a local-part character. So the
//   scan just moves to the next '@'.
//
// Everything runs on a latin1 string: every pattern character is ASCII
// and non-ASCII bytes are never inside a match, so one byte per char
// keeps the output byte-for-byte identical without UTF-8 decode/encode.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const LOCAL = new Uint8Array(256);
const DOMAIN = new Uint8Array(256);
const LETTER = new Uint8Array(256);
for (let c = 0; c < 256; c++) {
  const alnum = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  if (alnum || c === 46 || c === 95 || c === 37 || c === 43 || c === 45) LOCAL[c] = 1;
  if (alnum || c === 46 || c === 45) DOMAIN[c] = 1;
  if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) LETTER[c] = 1;
}

// Equivalent to s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
// '[EMAIL]'), anchored on '@' instead of trying every position.
function redactEmails(s) {
  const n = s.length;
  let pos = 0;
  let last = 0;
  let parts = null;
  while (true) {
    const at = s.indexOf('@', pos);
    if (at < 0) break;
    let start = at;
    const bound = parts ? last : 0;
    while (start > bound && LOCAL[s.charCodeAt(start - 1)]) start--;
    if (start === at) {
      pos = at + 1;
      continue;
    }
    let dend = at + 1;
    while (dend < n && DOMAIN[s.charCodeAt(dend)]) dend++;
    let matchEnd = -1;
    for (let d = dend - 1; d > at + 1; d--) {
      if (s.charCodeAt(d) !== 46) continue;
      let t = d + 1;
      while (t < dend && LETTER[s.charCodeAt(t)]) t++;
      if (t - d > 2) {
        matchEnd = t;
        break;
      }
    }
    if (matchEnd < 0) {
      pos = at + 1;
      continue;
    }
    if (!parts) parts = [];
    parts.push(s.slice(last, start), '[EMAIL]');
    last = matchEnd;
    pos = matchEnd;
  }
  if (!parts) return s;
  parts.push(s.slice(last));
  return parts.join('');
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inputDir).find((f) => f.endsWith('.in'));
let text = readFileSync(inputDir + '/' + name, 'latin1');
text = text.replace(/(?:sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g, '[KEY]');
text = redactEmails(text);
// The card pattern unrolled: (?:\d{4}[- ]?){3}\d{4} written out, same matches.
text = text.replace(/\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/g, '[CARD]');
writeFileSync(outputDir + '/' + name.slice(0, -3) + '.out', text, 'latin1');
