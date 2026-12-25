// English letters for Hindi, from the spelling plus the one thing Hindi spelling doesn't show:
// which "inherent a" sounds are silent (करना is "karna", not "karanaa").
// We used the transliteration API first; it sometimes invented words (दूकानदार -> "thekandar"),
// which is the worst thing a reading helper can do. Rules can be plain, but never make things up.
const VOWEL = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऍ': 'e', 'ऑ': 'o' };
const SIGN = { '\u093E': 'aa', '\u093F': 'i', '\u0940': 'ee', '\u0941': 'u', '\u0942': 'oo', '\u0943': 'ri', '\u0947': 'e', '\u0948': 'ai', '\u094B': 'o', '\u094C': 'au', '\u0945': 'e', '\u0949': 'o' };
const CONS = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l' };
const DOTTED = { 'क': 'q', 'ख': 'kh', 'ग': 'gh', 'ज': 'z', 'फ': 'f' };
const NUKTA = '\u093C', VIRAMA = '\u094D', ANUSVARA = '\u0902', CANDRA = '\u0901', VISARGA = '\u0903';
const USUAL = { 'में': 'mein', 'मैं': 'main', 'हैं': 'hain', 'नहीं': 'nahin' };

/** Syllables: { c: consonant sound or '', v: vowel sound or '' after a virama, inherent, nasal, tail } */
function syllables(word) {
  const chars = [...word.normalize('NFD').replace(/[\u200c\u200d]/g, '')];
  const out = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (CONS[ch]) {
      const s = { c: CONS[ch], v: 'a', inherent: true, nasal: false, tail: '' };
      if (chars[i + 1] === NUKTA) { s.c = DOTTED[ch] ?? s.c; i++; }
      // ज्ञ is said "gy"
      if (ch === 'ज' && chars[i + 1] === VIRAMA && chars[i + 2] === 'ञ') { s.c = 'gy'; i += 2; }
      if (chars[i + 1] === VIRAMA) { s.v = ''; s.inherent = false; i++; }
      else if (SIGN[chars[i + 1]]) { s.v = SIGN[chars[i + 1]]; s.inherent = false; i++; }
      out.push(s);
    } else if (VOWEL[ch]) out.push({ c: '', v: VOWEL[ch], inherent: false, nasal: false, tail: '' });
    else if (out.length && (ch === ANUSVARA || ch === CANDRA)) out.at(-1).nasal = ch;
    else if (out.length && ch === VISARGA) out.at(-1).tail = 'h';
    else if (ch >= '\u0966' && ch <= '\u096F') out.push({ c: String(ch.charCodeAt(0) - 0x0966), v: '', inherent: false, nasal: false, tail: '' });
    else if (ch === '’' || ch === '\'') out.push({ c: '’', v: '', inherent: false, nasal: false, tail: '' });
  }
  return out;
}

function one(word) {
  if (USUAL[word]) return USUAL[word];
  const s = syllables(word);
  const n = s.length;
  // Silent "a" at the end, unless it follows a cluster that needs it (mitra, satya).
  const last = s[n - 1];
  if (n > 1 && last.inherent && !last.nasal && !(s[n - 2].c && !s[n - 2].v && ['r', 'y', 'v'].includes(last.c))) last.v = '';
  // Silent "a" inside a word: between a vowel on the left and a consonant with its vowel on the right.
  for (let i = n - 2; i > 0; i--) {
    const here = s[i], left = s[i - 1], right = s[i + 1];
    if (here.inherent && !here.nasal && !here.tail && left.v && !left.nasal && right.c && right.v) here.v = '';
  }
  let out = '';
  for (let i = 0; i < n; i++) {
    const { c, v, nasal, tail } = s[i];
    const next = s[i + 1];
    let vowel = v;
    // the way people type Hindi: long vowels are single letters at the end of a word
    if (i === n - 1 && !nasal && (c || n > 1)) vowel = { aa: 'a', ee: 'i', oo: 'u' }[v] ?? v;
    const sound = c === 'v' && i && !s[i - 1].v && s[i - 1].c ? 'w' : c;
    out += sound + vowel;
    if (nasal) out += next && /^(p|b|m)/.test(next.c) ? 'm' : 'n';
    out += tail;
  }
  return out;
}

// punctuation inside a token (उछल-कूद, हाँ,उछल) is kept where it is
export const romanizeHindi = (word) => word.normalize('NFC').split(/([-,;:!?.]+)/).map((part, i) => (i % 2 || !part ? part : one(part))).join('');
