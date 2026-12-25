// How much of a line has been read. Used by the app (live) and by tools/stt/measure.mjs.
// This is deliberately lenient and is never shown as a score: it only decides when to move on.

export const tokens = (line) => line.split(/(?<=[\s—–])|(?<=-{2,})/).map((t) => t.trim()).filter(Boolean);
export const bare = (token) => token.normalize('NFC').replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');

// Spelling differences that are not reading mistakes (speech-to-text picks its own spelling).
export function fold(word) {
  return word.normalize('NFD')
    .replace(/[\u093C\u09BC\u0A3C\u0ABC\u0B3C\u0CBC\u200C\u200D]/g, '') // nukta, joiners
    .replace(/\u0901/g, '\u0902').replace(/\u0A81/g, '\u0A82').replace(/\u0A70/g, '\u0A02').replace(/[\u0981\u0B01\u0A71]/g, '') // chandrabindu, tippi, addak
    .replace(/[\u0D7A-\u0D7E]/g, (c) => ['\u0D23', '\u0D28', '\u0D30', '\u0D32', '\u0D33'][c.charCodeAt(0) - 0x0D7A] + '\u0D4D') // Malayalam chillu letters
    .replace(/\u092F\u0947/g, '\u090F').replace(/\u092F\u0940/g, '\u0908') // ये/ए, यी/ई
    .replace(/\u0940/g, '\u093F').replace(/\u0942/g, '\u0941') // long/short i and u
    .replace(/\u0B40/g, '\u0B3F').replace(/\u0B42/g, '\u0B41')
    .replace(/\u09C0/g, '\u09BF').replace(/\u09C2/g, '\u09C1').replace(/\u0A40/g, '\u0A3F').replace(/\u0A42/g, '\u0A41').replace(/\u0AC0/g, '\u0ABF').replace(/\u0AC2/g, '\u0AC1')
    .replace(/\u0B5F/g, '\u0B2F') // ୟ/ଯ
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '')
    .toLowerCase();
}

function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}
export function similar(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  return 1 - distance([...a], [...b]) / Math.max([...a].length, [...b].length);
}

/**
 * Align what was heard with the words of the line, in order.
 * Returns which line words were heard: hit[i] is true or false.
 * A heard word may also cover two line words that speech-to-text glued together.
 */
export function align(lineWords, transcript) {
  const want = lineWords.map(fold);
  const got = tokens(transcript).map((t) => fold(bare(t))).filter(Boolean);
  const n = want.length, m = got.length;
  const score = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const from = Array.from({ length: n + 1 }, () => new Array(m + 1));
  const set = (i, j, s, step) => { if (s > score[i][j] || !from[i][j]) { score[i][j] = s; from[i][j] = step; } };
  // short words must match closely; longer words may be half right
  const need = (w) => ([...w].length <= 2 ? 0.99 : 0.55);
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (i) set(i, j, score[i - 1][j], [1, 0, []]);
      if (j) set(i, j, score[i][j - 1], [0, 1, []]);
      if (i && j) {
        const s = similar(want[i - 1], got[j - 1]);
        if (s >= need(want[i - 1])) set(i, j, score[i - 1][j - 1] + s, [1, 1, [i - 1]]);
      }
      if (i > 1 && j) {
        const both = want[i - 2] + want[i - 1];
        const s = similar(both, got[j - 1]);
        // long enough to hold both, or "कितने" alone would light "कितने का"
        if (s >= 0.7 && [...got[j - 1]].length >= [...both].length - 1) set(i, j, score[i - 2][j - 1] + 2 * s, [2, 1, [i - 2, i - 1]]);
      }
      if (i && j > 1) {
        const s = similar(want[i - 1], got[j - 2] + got[j - 1]);
        if (s >= 0.7) set(i, j, score[i - 1][j - 2] + s, [1, 2, [i - 1]]);
      }
    }
  }
  const hit = new Array(n).fill(false);
  for (let i = n, j = m; i || j;) {
    const [di, dj, words] = from[i][j];
    for (const w of words) hit[w] = true;
    i -= di; j -= dj;
  }
  return hit;
}

export const ACCEPT = 0.6; // share of the line's words that must be heard

/**
 * state of a reading: coverage (0-1), whether it is enough to move on,
 * and whether the reader seems to have reached the end of the line.
 */
export function judge(lineWords, transcript) {
  const hit = align(lineWords, transcript);
  const total = lineWords.length || 1;
  const heard = hit.filter(Boolean).length;
  const coverage = heard / total;
  // one- and two-word lines: any one word is enough
  const enough = total <= 2 ? heard >= 1 : coverage >= ACCEPT;
  const atEnd = hit.slice(-2).some(Boolean);
  const complete = total <= 2 ? heard === total : hit[total - 1] && coverage >= 0.8;
  return { hit, coverage, enough, atEnd, complete };
}
