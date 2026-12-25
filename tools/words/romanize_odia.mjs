// Letter-by-letter English spelling of Odia. Odia is written as it is spoken (no dropped vowels),
// so rules are more faithful for a learner than the transliteration API, which returned
// "Mycenae" for ମାଇକିନିଆ and "Zee" for ଜେଜୀ (see README, "What we learned about the APIs").
const VOWEL = { 'ଅ': 'a', 'ଆ': 'aa', 'ଇ': 'i', 'ଈ': 'ee', 'ଉ': 'u', 'ଊ': 'oo', 'ଋ': 'ru', 'ଏ': 'e', 'ଐ': 'ai', 'ଓ': 'o', 'ଔ': 'au' };
const SIGN = { '\u0B3E': 'aa', '\u0B3F': 'i', '\u0B40': 'ee', '\u0B41': 'u', '\u0B42': 'oo', '\u0B43': 'ru', '\u0B47': 'e', '\u0B48': 'ai', '\u0B4B': 'o', '\u0B4C': 'au' };
const CONS = { 'କ': 'k', 'ଖ': 'kh', 'ଗ': 'g', 'ଘ': 'gh', 'ଙ': 'ng', 'ଚ': 'ch', 'ଛ': 'chh', 'ଜ': 'j', 'ଝ': 'jh', 'ଞ': 'ny', 'ଟ': 't', 'ଠ': 'th', 'ଡ': 'd', 'ଢ': 'dh', 'ଣ': 'n', 'ତ': 't', 'ଥ': 'th', 'ଦ': 'd', 'ଧ': 'dh', 'ନ': 'n', 'ପ': 'p', 'ଫ': 'ph', 'ବ': 'b', 'ଭ': 'bh', 'ମ': 'm', 'ଯ': 'j', 'ର': 'r', 'ଲ': 'l', 'ଳ': 'l', 'ଵ': 'b', 'ୱ': 'w', 'ଶ': 'sh', 'ଷ': 'sh', 'ସ': 's', 'ହ': 'h', 'ୟ': 'y' };
const NUKTA = '\u0B3C', VIRAMA = '\u0B4D';
const FLAP = { 'ଡ': 'r', 'ଢ': 'rh' };

// as people type it: a long vowel closing a longer word is one letter (ଜେଜୀ is "jeji"),
// and two long a's in a row get a hyphen so "gaa-anti" stays readable
const usual = (s) => s.replace(/aaaa/g, 'aa-a').replace(/(?<=\w{2,})(aa|ee|oo)$/, (v) => ({ aa: 'a', ee: 'i', oo: 'u' })[v]);

export function romanizeOdia(word) {
  const chars = [...word.normalize('NFC').replace(/[\u200c\u200d]/g, '')];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (CONS[c]) {
      let sound = CONS[c];
      if (chars[i + 1] === NUKTA) { sound = FLAP[c] ?? sound; i++; }
      // ଜ୍ଞ is pronounced "gy"
      if (c === 'ଜ' && chars[i + 1] === VIRAMA && chars[i + 2] === 'ଞ') { sound = 'gy'; i += 2; }
      out += sound;
      const next = chars[i + 1];
      if (next === VIRAMA) i++;
      else if (SIGN[next]) { out += SIGN[next]; i++; }
      else out += 'a';
    } else if (VOWEL[c]) out += VOWEL[c];
    else if (c === '\u0B02') out += 'ng';
    else if (c === '\u0B01') out += 'n';
    else if (c === '\u0B03') out += 'h';
    else if (c >= '\u0B66' && c <= '\u0B6F') out += String(c.charCodeAt(0) - 0x0b66);
    else if (c === '’' || c === '\'') out += '’';
    else if (c === '-') out += '-';
  }
  return usual(out);
}
