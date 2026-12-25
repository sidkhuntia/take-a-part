// English letters for Bengali, Gujarati, Marathi, Punjabi, Tamil, Telugu, Kannada and Malayalam.
// Unicode lays these scripts out alike (the same offset in each block is the same sound), so one
// table serves them all. Spelling rules only: plain, but never made up (see romanize_hindi.mjs).
const BASE = { mr: 0x900, bn: 0x980, pa: 0xa00, gu: 0xa80, ta: 0xb80, te: 0xc00, kn: 0xc80, ml: 0xd00 };
const DRAVIDIAN = new Set(['ta', 'te', 'kn', 'ml']); // every written "a" is said

const VOWEL = { 0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ee', 0x09: 'u', 0x0a: 'oo', 0x0b: 'ri', 0x0d: 'e', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x11: 'o', 0x12: 'o', 0x13: 'o', 0x14: 'au' };
const SIGN = { 0x3e: 'aa', 0x3f: 'i', 0x40: 'ee', 0x41: 'u', 0x42: 'oo', 0x43: 'ri', 0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au', 0x57: 'au' };
const CONS = { 0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'n', 0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'n', 0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n', 0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n', 0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm', 0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'zh', 0x35: 'v', 0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h' };
const CHILLU = { 0x7a: 'n', 0x7b: 'n', 0x7c: 'r', 0x7d: 'l', 0x7e: 'l', 0x7f: 'k' }; // Malayalam

/** Syllables: { o: letter offset, c: consonant sound, v: vowel sound, inherent, nasal, tail, double } */
function syllables(word, lang) {
  const base = BASE[lang], out = [];
  const blank = (more) => ({ o: 0, c: '', v: '', inherent: false, nasal: false, tail: '', double: false, ...more });
  const at = (ch) => (ch ? ch.codePointAt(0) - base : -1);
  const chars = [...word.normalize('NFC').replace(/[\u200c\u200d]/g, '')];
  let double = false;
  for (let i = 0; i < chars.length; i++) {
    const o = at(chars[i]), last = out.at(-1);
    if (o === 0x4e && lang === 'bn') out.push(blank({ c: 't' })); // khanda ta
    else if ((o === 0x5c || o === 0x5d || o === 0x5f) && lang === 'bn') out.push(blank({ o, c: { 0x5c: 'r', 0x5d: 'rh', 0x5f: 'y' }[o], v: 'a', inherent: true }));
    else if (CHILLU[o] && lang === 'ml') out.push(blank({ c: CHILLU[o] }));
    else if (CONS[o] || (o === 0x5c && lang === 'pa')) {
      const s = blank({ o, c: CONS[o] ?? 'r', v: 'a', inherent: true, double });
      double = false;
      if (at(chars[i + 1]) === 0x3c) {
        s.c = { 0x16: 'kh', 0x17: 'gh', 0x1c: 'z', 0x2b: 'f', 0x38: 'sh', 0x21: 'r', 0x22: 'rh', 0x2f: 'y' }[o] ?? s.c;
        i++;
      } else if (lang === 'bn' && o === 0x2f) s.c = 'j';
      const next = at(chars[i + 1]);
      if (next === 0x4d) { s.v = ''; s.inherent = false; i++; }
      else if (SIGN[next]) { s.v = SIGN[next]; s.inherent = false; i++; }
      // Bengali ya-phala and ba-phala
      if (lang === 'bn' && last && !last.v && last.c && !last.inherent) {
        if (o === 0x2f) s.c = 'y';
      }
      out.push(s);
    } else if (VOWEL[o]) out.push(blank({ v: VOWEL[o] }));
    else if (lang === 'pa' && o === 0x71) double = true; // addak
    else if (last && (o === 0x02 || (lang === 'pa' && (o === 0x70 || o === 0x01)))) last.nasal = 'anusvara';
    else if (last && o === 0x01 && lang !== 'te') last.nasal = 'candra';
    else if (last && o === 0x03) last.tail = 'h';
    else if (o >= 0x66 && o <= 0x6f) out.push(blank({ c: String(o - 0x66) }));
    else if (chars[i] === '’' || chars[i] === '\'') out.push(blank({ c: '’' }));
  }
  return out;
}

function one(word, lang) {
  const s = syllables(word, lang);
  const n = s.length;
  const south = DRAVIDIAN.has(lang);
  const inherent = lang === 'bn' ? 'o' : 'a';
  for (const x of s) if (x.inherent) x.v = inherent;
  if (!south && n > 1) {
    // silent "a" at the end of a word, and between a vowel and a consonant with its vowel
    const last = s[n - 1];
    if (last.inherent && !last.nasal && !(s[n - 2].c && !s[n - 2].v)) last.v = '';
    for (let i = n - 2; i > 0; i--) {
      const here = s[i], left = s[i - 1], right = s[i + 1];
      if (here.inherent && !here.nasal && !here.tail && left.v && !left.nasal && right.c && right.v) here.v = '';
    }
  }
  let out = '';
  for (let i = 0; i < n; i++) {
    let { o, c, v, nasal, tail, double } = s[i];
    const prev = s[i - 1], next = s[i + 1];
    const afterNasal = prev && (prev.nasal || (!prev.v && /^[nm]$/.test(prev.c)));
    const twin = (prev && !prev.v && prev.o === o) || (next && !v && next.o === o);
    const between = prev && prev.v && v && !twin; // one consonant between two vowels
    // Malayalam says these as "nj" and "ng"; doubled, the first half is silent in spelling
    if (lang === 'ml' && (o === 0x1e || o === 0x19)) c = next && !v && next.o === o ? '' : o === 0x1e ? 'nj' : 'ng';
    if (lang === 'ta') {
      if (o === 0x1e) c = 'nj';
      if (o === 0x15) c = !twin && (afterNasal || between) ? 'g' : 'k';
      if (o === 0x1a) c = twin || (!v && i === n - 1) ? 'ch' : afterNasal ? 'j' : 's';
      if (o === 0x1f) c = !twin && (afterNasal || between) ? 'd' : 't';
      if (o === 0x24) c = twin ? 't' : afterNasal || between ? 'dh' : 'th';
      if (o === 0x2a && afterNasal) c = 'b';
      if (o === 0x31 && twin) c = v ? 'r' : 't';
    } else if (lang === 'ml') {
      if (o === 0x24) c = 'th';
      if (o === 0x26) c = 'd';
      if (o === 0x1f && between) c = 'd';
      if (o === 0x31 && twin) c = 't';
      // a written half-u at the end of a word
      if (i === n - 1 && !v && c && ![...word].some((ch) => ch.codePointAt(0) >= 0xd7a && word.endsWith(ch))) v = 'u';
    }
    if (lang === 'bn' && (o === 0x36 || o === 0x37 || o === 0x38)) c = next && !v && /^(t|th|r|n)$/.test(next.c) ? 's' : 'sh';
    // the way people type: long vowels are single letters at the end of a word
    if (!south && i === n - 1 && !nasal && (c || n > 1)) v = { aa: 'a', ee: 'i', oo: 'u' }[v] ?? v;
    out += (double ? c[0] : '') + c + v;
    if (nasal) {
      if (next && /^(p|b|m)/.test(next.c)) out += 'm';
      else if (!next && south) out += 'm';
      else out += 'n';
    }
    out += tail;
  }
  return out;
}

// punctuation inside a token is kept where it is
export const romanize = (word, lang) => word.normalize('NFC').split(/([-,;:!?.]+)/).map((part, i) => (i % 2 || !part ? part : one(part, lang))).join('');
