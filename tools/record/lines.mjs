// Builds the recording script. Every line is cut out of sources/*.txt, never typed.
import fs from 'node:fs';
const src = (id) => fs.readFileSync(new URL(`../../sources/${id}.txt`, import.meta.url), 'utf8');

function cut(text, start, end) {
  start = start.normalize('NFC'); end = end.normalize('NFC');
  const a = text.indexOf(start);
  if (a < 0) throw new Error('start not found: ' + start);
  const b = text.indexOf(end, a);
  if (b < 0 || b - a > 200) throw new Error('end not found: ' + end);
  return text.slice(a, b + end.length);
}
const hiText = src('idgah');
const hindi = [
  ['तुम डरना', 'न डरना।'], ['यह चिमटा कितने', 'का है?'], ['बिकाऊ क्यों नहीं', 'लाये हैं?'],
  ['तो बताते', 'का है?'], ['ठीक-ठीक पाँच', 'चलते बनो।'], ['यह चिमटा क्यों लाया', 'क्या करेगा?'],
  ['खिलौना क्यों नहीं है?', 'हो गयी।'], ['यह चिमटा कहाँ', '?'], ['मैंने मोल', 'लिया है।'],
  ['तुम्हारी उँगलियाँ तवे', 'इसे लिया।'],
].map(([s, e]) => cut(hiText, s, e));

const orText = src('rebati');
const odia = [
  ['ବାପା ବାସୁ', 'ଡାକିଛନ୍ତି।'], ['ଆଜ୍ଞା, ମୁଁ ସେହି', 'ହେଉଥିଲି।'], ['ନାମଟି ଯେପରି', 'ବାସୁଦେବ।'],
  ['ହଁରେ ଶ୍ୟାମ', 'କ’ଣ?'], ['ରେବୀ ଧାଇଁ', 'ଦେଖାଇଲା।'], ['ବାପା, ଖରାରେ', 'ଦେବୁ।'],
  ['ଆହା ବାପା, ବିଦେଶକୁ', 'ହରେଇଲୁରେ !'], ['ଦୁଇ ବରଷ ମଧ୍ୟରେ', 'ପଢ଼ିଗଲାଣି।'], ['ନାହିଁ ନାହିଁ ମୋ’', 'ଦେବ?'],
  ['ଦିଅ ଦିଅ', 'ଅଛି।'],
].map(([s, e]) => cut(orText, s, e));

const PLAN = ['skip', 'wrong', 'swap', 'skip', 'wrong', 'half', 'repeat', 'skip', 'wrong', 'offscript'];
export const words = (line) => line.split(/(?<=\s|—|–)/).map((w) => w.trim()).filter(Boolean);
const isWord = (w) => /[\p{L}\p{M}\p{N}]/u.test(w);

export const takes = [];
for (const [lang, lines] of [['hi', hindi], ['od', odia]]) {
  for (const mode of ['normal', 'slow', 'mistake']) {
    lines.forEach((line, i) => {
      const take = { id: `${lang}-${mode}-${String(i + 1).padStart(2, '0')}`, lang, mode, n: i + 1, line };
      if (mode === 'mistake') {
        const idx = words(line).map((w, k) => (isWord(w) ? k : -1)).filter((k) => k >= 0);
        const mid = idx[Math.floor((idx.length - 1) / 2)];
        const type = PLAN[i];
        take.mistake = type;
        take.targets = type === 'offscript' ? [] : type === 'swap' ? [mid, idx[idx.indexOf(mid) + 1]] : [mid];
      }
      takes.push(take);
    });
  }
}
takes.push({ id: 'silence', lang: 'none', mode: 'silence', n: 1, line: '' });
