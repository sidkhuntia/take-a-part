// Generate one clip per performed line, level and trim it, and write the data the app loads.
// Re-running is free: TTS responses are cached, and finished clips are skipped.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { tts, spent } from '../lib/sarvam.mjs';
import { master, duration } from './master.mjs';

const root = new URL('../../', import.meta.url).pathname;
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
import { LANGUAGES } from '../lib/languages.mjs';
const sources = JSON.parse(fs.readFileSync(new URL('../../sources/sources.json', import.meta.url), 'utf8'));
fs.mkdirSync(path.join(root, 'public/audio/l'), { recursive: true });
fs.mkdirSync(path.join(root, 'public/data'), { recursive: true });

const scenes = read('content/scenes.json');
const voices = read('content/voices.json');
const only = process.argv[2]; // "featured" to do only the two featured scenes first
for (const [id, story] of Object.entries(scenes)) {
  const script = read(`content/script/${id}.json`);
  if (story.library) {
    // no audio is made here: the Worker voices a library line the first time someone listens (worker/books.js)
    const lines = script.map((l) => ({ n: l.n, scene: l.scene, speaker: l.speaker, text: l.text, dur: Number(Math.max(2, l.text.length / 11).toFixed(2)) }));
    fs.writeFileSync(path.join(root, `public/data/${id}.json`), JSON.stringify({ id, ...story, scenes: story.scenes.map(({ from, to, ...s }) => s), cast: voices[id], lines, source: sources[id].url }));
    continue;
  }
  const dataFile = path.join(root, `public/data/${id}.json`);
  const previous = fs.existsSync(dataFile) ? read(`public/data/${id}.json`) : { lines: [] };
  const known = new Map(previous.lines.filter((l) => l.audio).map((l) => [l.audio, l.dur]));
  const lines = script.map((l) => ({ n: l.n, scene: l.scene, speaker: l.speaker, text: l.text }));
  const jobs = lines.filter((l) => l.speaker !== 'break' && (only !== 'featured' || l.scene === story.featured));
  let done = 0;
  async function one(line) {
    const v = voices[id][line.speaker];
    if (!v) throw new Error(`${id}: no voice for ${line.speaker}`);
    const params = { text: line.text, language: LANGUAGES[story.language].tts, speaker: v.voice, pace: v.pace, pitch: v.pitch };
    const name = crypto.createHash('sha256').update(JSON.stringify(params)).digest('hex').slice(0, 16) + '.mp3';
    const out = path.join(root, 'public/audio/l', name);
    let dur = known.get(name);
    if (!fs.existsSync(out)) dur = await master(await tts(params), out);
    else if (!dur) dur = await duration(out);
    line.audio = name;
    line.dur = dur;
    if (++done % 50 === 0) console.log(id, done, '/', jobs.length, 'spent', spent().toFixed(1));
  }
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) await one(queue.shift()); }));
  // lines generated on an earlier run but not part of this pass keep their audio
  for (const l of lines) if (!l.audio) { const p = previous.lines[l.n]; if (p && p.text === l.text && p.speaker === l.speaker && p.audio) { l.audio = p.audio; l.dur = p.dur; } }
  const cast = Object.fromEntries(Object.entries(voices[id]).map(([k, { name, native, role }]) => [k, { name, native, role }]));
  fs.writeFileSync(dataFile, JSON.stringify({ id, ...story, scenes: story.scenes.map(({ from, to, ...s }) => s), cast, lines, source: sources[id].url }));
  console.log(id, 'done:', jobs.length, 'clips; spent', spent().toFixed(2));
}
