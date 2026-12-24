// Measures how well realtime speech-to-text follows a reading and how often it silently
// "corrects" a mistake, then scores the acceptance rule in public/js/follow.js.
//
//   node tools/stt/measure.mjs synth   synthetic readers (TTS): normal, slow, halting, mistakes, silence, noise
//   node tools/stt/measure.mjs mine    the owner's recordings in ~/.config/take-a-part/fixtures
//
// Transcripts are cached, so re-running after changing the rule costs nothing.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tts, spent, HOME } from '../lib/sarvam.mjs';
import { transcribe, pcm16k } from './realtime.mjs';
import { tokens, bare, judge, fold, similar } from '../../public/js/follow.js';

const root = new URL('../../', import.meta.url).pathname;
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const set = process.argv[2] || 'synth';
const work = path.join(HOME, 'measure');
fs.mkdirSync(path.join(work, 'audio'), { recursive: true });
const hash = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 20);
const words = (line) => tokens(line).map(bare).filter(Boolean);

async function synthCases() {
  const cases = [];
  const spec = [
    ['hi', 'idgah', 'hi-IN', 'aditya_hi_conversational', ['tongs', 'home', 'showdown']],
    ['od', 'rebati', 'od-IN', 'prasanta_or_documentary', ['study', 'match', 'waiting']],
  ];
  for (const [lang, story, code, voice, scenes] of spec) {
    const script = read(`content/script/${story}.json`).filter((l) => scenes.includes(l.scene) && l.speaker !== 'narrator' && l.speaker !== 'break');
    const picked = script.filter((l) => words(l.text).length >= 3 && words(l.text).length <= 14).slice(0, 8);
    const pool = [...new Set(read(`content/script/${story}.json`).flatMap((l) => words(l.text)).filter((w) => [...w].length >= 4))];
    const say = async (text, pace = 1) => {
      const file = path.join(work, 'audio', hash(`${voice}|${pace}|${text}`) + '.mp3');
      if (!fs.existsSync(file)) fs.writeFileSync(file, await tts({ text, language: code, speaker: voice, pace }));
      return file;
    };
    for (const [i, l] of picked.entries()) {
      const w = words(l.text);
      const mid = Math.floor((w.length - 1) / 2);
      const other = pool.filter((x) => similar(fold(x), fold(w[mid])) < 0.3)[(i * 37) % 50];
      const add = async (variant, said, pace, extra = {}) => cases.push({ id: `${lang}-${variant}-${i}`, lang, variant, expected: w, said, file: await say(said.join(' '), pace), ...extra });
      await add('normal', w, 1);
      await add('slow', w, 0.6);
      await add('skip', w.filter((_, k) => k !== mid), 0.9, { target: w[mid] });
      await add('wrong', w.map((x, k) => (k === mid ? other : x)), 0.9, { target: w[mid], instead: other });
      await add('half', w.slice(0, Math.ceil(w.length / 2)), 0.9);
      await add('offscript', words(picked[(i + 3) % picked.length].text), 0.9);
      // halting: word by word with long gaps, the way a slow reader sounds
      const parts = [];
      for (const x of w) parts.push(await say(x, 0.8));
      const halting = path.join(work, 'audio', `halting-${lang}-${hash(w.join(' '))}.wav`);
      if (!fs.existsSync(halting)) {
        const inputs = parts.flatMap((p) => ['-i', p]);
        const filter = parts.map((_, k) => `[${k}:a]aresample=16000,apad=pad_dur=0.8[a${k}]`).join(';') + ';' + parts.map((_, k) => `[a${k}]`).join('') + `concat=n=${parts.length}:v=0:a=1`;
        execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', filter, halting]);
      }
      cases.push({ id: `${lang}-halting-${i}`, lang, variant: 'halting', expected: w, said: w, file: halting });
      const noisy = path.join(work, 'audio', `noisy-${lang}-${hash(w.join(' '))}.wav`);
      const clean = await say(w.join(' '), 1);
      if (!fs.existsSync(noisy)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', clean, '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.06', '-filter_complex', '[0:a]aresample=16000[s];[1:a]aresample=16000[n];[s][n]amix=inputs=2:duration=first:normalize=0', noisy]);
      cases.push({ id: `${lang}-noisy-${i}`, lang, variant: 'noisy', expected: w, said: w, file: noisy });
      const silent = path.join(work, 'audio', 'silence.wav');
      const hiss = path.join(work, 'audio', 'noise-only.wav');
      if (!fs.existsSync(silent)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '5', silent]);
      if (!fs.existsSync(hiss)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.15:r=16000', '-t', '5', hiss]);
      if (i < 3) {
        cases.push({ id: `${lang}-silence-${i}`, lang, variant: 'silence', expected: w, said: [], file: silent });
        cases.push({ id: `${lang}-noiseonly-${i}`, lang, variant: 'noiseonly', expected: w, said: [], file: hiss });
      }
    }
  }
  return cases;
}

function myCases() {
  const dir = path.join(HOME, 'fixtures');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  return manifest.filter((t) => fs.existsSync(path.join(dir, 'recordings', t.id + '.webm'))).map((t) => {
    const w = t.words.map(bare);
    const c = { id: t.id, lang: t.lang === 'none' ? 'hi' : t.lang, variant: t.mode === 'mistake' ? t.mistake : t.mode, expected: w.filter(Boolean), file: path.join(dir, 'recordings', t.id + '.webm') };
    if (t.targets?.length) c.target = w[t.targets[0]];
    return c;
  });
}

const cases = set === 'mine' ? myCases() : await synthCases();
if (!cases.length) { console.log('no cases'); process.exit(0); }
const resultFile = path.join(work, `${set}.json`);
const results = fs.existsSync(resultFile) ? JSON.parse(fs.readFileSync(resultFile, 'utf8')) : {};
const jobs = cases.flatMap((c) => [false, true].map((hint) => ({ c, hint, key: `${c.id}|${hint}|${hash(fs.readFileSync(c.file))}` }))).filter((j) => !results[j.key]);
console.log(set, cases.length, 'cases;', jobs.length, 'to transcribe; spent', spent().toFixed(1));
await Promise.all(Array.from({ length: 4 }, async () => {
  while (jobs.length) {
    const { c, hint, key } = jobs.shift();
    try {
      results[key] = await transcribe(pcm16k(c.file), c.lang, hint ? [...new Set(c.expected)] : []);
    } catch (e) { console.log('failed', c.id, e.message.slice(0, 160)); }
    fs.writeFileSync(resultFile, JSON.stringify(results));
  }
}));

const rows = [];
for (const hint of [false, true]) {
  for (const variant of [...new Set(cases.map((c) => c.variant))]) {
    for (const lang of ['hi', 'od']) {
      const group = cases.filter((c) => c.variant === variant && c.lang === lang)
        .map((c) => ({ c, r: results[`${c.id}|${hint}|${hash(fs.readFileSync(c.file))}`] })).filter((x) => x.r);
      if (!group.length) continue;
      const judged = group.map(({ c, r }) => ({ c, r, j: judge(c.expected, r.text) }));
      const row = { hint: hint ? 'yes' : 'no', lang, variant, n: group.length, movesOn: `${judged.filter((x) => x.j.enough).length}/${group.length}`, coverage: +(judged.reduce((s, x) => s + x.j.coverage, 0) / group.length).toFixed(2) };
      const targeted = judged.filter((x) => x.c.target);
      // silently corrected: the transcript contains the word that was skipped or replaced
      if (targeted.length) row.corrected = `${targeted.filter((x) => x.r.text.split(/[\s—–]+/).some((t) => similar(fold(bare(t)), fold(x.c.target)) >= 0.8)).length}/${targeted.length}`;
      rows.push(row);
    }
  }
}
console.table(rows);
fs.writeFileSync(path.join(work, `${set}-summary.json`), JSON.stringify(rows, null, 1));
console.log('spent', spent().toFixed(2));
