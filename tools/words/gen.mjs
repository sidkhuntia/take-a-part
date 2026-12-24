// Everything a word tap needs, generated once: English letters, meaning in context, audio,
// plus an English version of each line. Usage: node tools/words/gen.mjs text|audio [featured]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { tts, chat, transliterate, spent } from '../lib/sarvam.mjs';
import { master } from '../audio/master.mjs';
import { tokens, bare } from '../lib/words.mjs';
import { romanizeOdia } from './romanize_odia.mjs';

const root = new URL('../../', import.meta.url).pathname;
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const [stage, only] = process.argv.slice(2);
const scenes = read('content/scenes.json');
const voices = read('content/voices.json');
const GLOSSARY = {
  idgah: 'Premchand\'s Hindi story "Idgah": on Eid, a poor boy Hamid buys iron tongs (चिमटा) for his grandmother Amina with three paise. पैसे are paise, not rupees. भिश्ती is a water carrier toy.',
  rebati: 'Fakir Mohan Senapati\'s Odia story "Rebati". ଜେଜୀ / ବୁଢ଼ୀ is Rebati\'s grandmother. ବାଡ଼ି as a disease is cholera. ବାଡ଼ି elsewhere is the back garden.',
};

async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => { while (queue.length) await fn(queue.shift()); }));
}
const parse = (t) => JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));

async function meanings(id, language, lines) {
  const system = `You help an adult who is learning to read ${language}. Story: ${GLOSSARY[id]}
You get numbered lines, each with its words listed in order. For every line give:
"t": a plain, faithful English translation of that line (a line may be only part of a sentence; translate just that part, add nothing),
"m": an array with one short English meaning (1 to 4 words) for EACH listed word, in the same order and the same count, as used in this line.
Reply with JSON only: {"lines":[{"n":1,"t":"...","m":["..."]}]}`;
  const ask = (batch) => batch.map((l) => `${l.n}. ${l.text}\n   words (${l.words.length}): ${l.words.map((w, i) => `${i + 1}:${w}`).join(' ')}`).join('\n');
  const out = {};
  const INDIC = /[\u0900-\u097F\u0B00-\u0B7F]/; // an "English" answer still in Indian script is a failure
  const english = (x) => typeof x === 'string' && x.trim() && !INDIC.test(x.replace(/[\u0964\u0965]/g, ''));
  const good = (l, got) => got && english(got.t) && Array.isArray(got.m) && got.m.length === l.words.length && got.m.every(english);
  async function request(batch, salt) {
    const r = await chat([{ role: 'system', content: system }, { role: 'user', content: ask(batch) }], { max_tokens: 3000, salt });
    let list = [];
    try { list = parse(r.text).lines; } catch { /* handled by the length check */ }
    return batch.filter((l) => {
      const got = list.find((x) => Number(x.n) === l.n);
      if (good(l, got)) { out[l.n] = { t: got.t, m: got.m }; return false; }
      return true;
    });
  }
  const batches = [];
  for (let i = 0; i < lines.length; i += 6) batches.push(lines.slice(i, i + 6));
  const failed = [];
  await pool(batches, 3, async (b) => failed.push(...await request(b)));
  for (const l of failed) {
    let left = [l];
    for (let t = 1; t <= 3 && left.length; t++) left = await request(left, t);
    if (left.length) await inHalves(l);
  }
  // A very long line sometimes comes back with the wrong word count: ask for it in two halves.
  async function inHalves(l) {
    const mid = Math.ceil(l.words.length / 2);
    const halves = [l.words.slice(0, mid), l.words.slice(mid)].map((words) => ({ n: l.n, text: words.join(' '), words }));
    const got = [];
    for (const h of halves) {
      delete out[l.n];
      let left = [h];
      for (let t = 0; t <= 2 && left.length; t++) left = await request(left, t + 10);
      if (left.length) return console.log(id, 'no meanings for line', l.n);
      got.push(out[l.n]);
    }
    out[l.n] = { t: `${got[0].t} ${got[1].t}`, m: [...got[0].m, ...got[1].m] };
  }
  return out;
}

// The transliteration API is accurate with a whole line for context but mangles some lone words
// (दिल came back as "Theil"), so Hindi is sent line by line and aligned word for word.
const latinWords = (s) => tokens(s).map(bare).filter(Boolean).map((w) => w.toLowerCase());
async function romanizeWords(words, input = words.join(' ')) {
  const out = latinWords(await transliterate(input, 'hi-IN'));
  if (out.length === words.length) return out;
  if (words.length === 1) return [out.join(' ')];
  const mid = Math.ceil(words.length / 2);
  return [...await romanizeWords(words.slice(0, mid)), ...await romanizeWords(words.slice(mid))];
}
const romanizeLine = (l) => romanizeWords(l.words, l.text);

// Hand corrections where the model got a line wrong (our English, never story text).
function applyOverrides(data, id, lines) {
  const file = `content/overrides/${id}.json`;
  if (!fs.existsSync(path.join(root, file))) return;
  for (const [text, fix] of Object.entries(read(file))) {
    const l = lines.find((x) => x.text === text.normalize('NFC'));
    if (!l) continue;
    const entry = (data.lines[l.n] ??= {});
    if (fix.t) entry.t = fix.t;
    l.words.forEach((w, i) => { if (fix.m?.[w] && entry.m) entry.m[i] = fix.m[w]; });
  }
}

for (const [id, story] of Object.entries(scenes)) {
  const script = read(`content/script/${id}.json`).filter((l) => l.speaker !== 'break' && (only !== 'featured' || l.scene === story.featured));
  const lines = script.map((l) => ({ n: l.n, text: l.text, words: tokens(l.text).map(bare).filter(Boolean) }));
  const unique = [...new Set(lines.flatMap((l) => l.words))];
  const file = `public/data/${id}.words.json`;
  const data = fs.existsSync(path.join(root, file)) ? read(file) : { words: {}, lines: {} };
  const save = () => fs.writeFileSync(path.join(root, file), JSON.stringify(data));

  if (stage === 'text') {
    for (const [n, got] of Object.entries(await meanings(id, story.language, lines))) Object.assign((data.lines[n] ??= {}), got);
    await pool(lines, 3, async (l) => {
      (data.lines[l.n] ??= {}).r = id === 'rebati' ? l.words.map(romanizeOdia) : await romanizeLine(l);
    });
    for (const w of unique) if (data.words[w]) delete data.words[w].r;
    applyOverrides(data, id, lines);
    save();
  } else if (stage === 'audio') {
    fs.mkdirSync(path.join(root, 'public/audio/w'), { recursive: true });
    const voice = voices[id].narrator.voice;
    let done = 0;
    await pool(unique, 3, async (w) => {
      const params = { text: w, language: id === 'rebati' ? 'od-IN' : 'hi-IN', speaker: voice, pace: 0.82 };
      const name = crypto.createHash('sha256').update(JSON.stringify(params)).digest('hex').slice(0, 16) + '.mp3';
      const out = path.join(root, 'public/audio/w', name);
      if (!fs.existsSync(out)) {
        try { await master(await tts(params), out); } catch (e) { console.log(id, 'word failed', w, e.message.slice(0, 120)); return; }
      }
      (data.words[w] ??= {}).a = name;
      if (++done % 200 === 0) { save(); console.log(id, done, '/', unique.length, 'spent', spent().toFixed(1)); }
    });
    save();
  } else throw new Error('stage must be text or audio');
  console.log(id, stage, 'done:', lines.length, 'lines,', unique.length, 'words; spent', spent().toFixed(2));
}
