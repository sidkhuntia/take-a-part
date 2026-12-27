// Puts the recording together: the phone screen beside the caption for that moment, with every sound
// at the time it was heard.
//   node tools/demo/compose.mjs <workdir> <out.mp4>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { apiKey } from '../lib/sarvam.mjs';

const [dir, film] = process.argv.slice(2);
const { frames, captions, spoken, sounds, cuts = [], end } = JSON.parse(fs.readFileSync(path.join(dir, 'events.json')));
const t0 = captions[0].t;
const total = (end - t0) / 1000;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const font = fs.readFileSync(new URL('../../public/fonts/tight-latin.woff2', import.meta.url)).toString('base64');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
for (const [i, c] of captions.entries()) {
  await page.setContent(`<style>
    @font-face{font-family:t;src:url(data:font/woff2;base64,${font});font-weight:800;font-stretch:80%}
    body{margin:0;width:1920px;height:1080px;background:#eef0f3;color:#14161c;font:36px/1.5 -apple-system,sans-serif}
    .phone{position:absolute;left:198px;top:38px;width:466px;height:1004px;background:#14161c}
    div.words{position:absolute;left:800px;top:0;height:1080px;width:940px;display:flex;flex-direction:column;justify-content:center}
    h1{font:800 88px/1.1 t,sans-serif;font-stretch:80%;margin:0 0 28px} p{margin:0;color:#4a505c}
  </style><div class="phone"></div><div class="words"><h1>${esc(c.title)}</h1><p>${esc(c.text)}</p></div>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(dir, `bg-${i}.png`) });
}
await browser.close();

// a concat list shows each picture from its moment to the next one's
const list = (name, items) => {
  const lines = items.flatMap(([file, from], i) => {
    const to = i + 1 < items.length ? items[i + 1][1] : end;
    return [`file '${file}'`, `duration ${Math.max(0.001, (to - from) / 1000).toFixed(3)}`];
  });
  fs.writeFileSync(path.join(dir, name), [...lines, `file '${items.at(-1)[0]}'`].join('\n'));
  return path.join(dir, name);
};
const before = frames.filter((f) => f.t <= t0).at(-1) || frames[0];
const screen = list('screen.txt', [[before.file, t0], ...frames.filter((f) => f.t > t0).map((f) => [f.file, f.t])]);
const behind = list('behind.txt', captions.map((c, i) => [`bg-${i}.png`, c.t]));

// a narrator speaks over the stretches where the app itself is silent
const NARRATION = {
  'You speak it. Now read it.': 'You speak it. Now read it. Take a Part is for people who speak a language, but read its script slowly.',
  'Pick a part': 'Pick a story, and take a part.',
  'Or ask what is happening': 'If you lose the thread, ask what is happening, and Gemma 4 explains the line.',
  'Hear yourself read it fluently': 'With your permission, it can clone your voice, and read your lines back fluently.',
  'Or bring your own': 'Or bring your own page, your own book, or your own words. Take a Part.',
};
const narration = [];
for (const c of captions.filter((c) => NARRATION[c.title])) {
  const file = path.join(dir, `say-${c.title.replace(/\W+/g, '-')}.mp3`);
  if (!fs.existsSync(file)) {
    const res = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: { 'api-subscription-key': apiKey(), 'content-type': 'application/json' },
      body: JSON.stringify({ text: NARRATION[c.title], target_language_code: 'en-IN', model: 'bulbul:v4-flash', speaker: 'sarang_en_narration', output_audio_codec: 'mp3' }),
    });
    if (!res.ok) throw new Error(`narration: ${res.status} ${await res.text()}`);
    fs.writeFileSync(file, Buffer.from((await res.json()).audios[0], 'base64'));
  }
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
  const last = narration.at(-1);
  narration.push({ file, at: 0, rate: 1, start: Math.max(c.t + 300, last ? last.start + last.seconds * 1000 + 300 : 0), length: 60, seconds });
}

const clips = [
  ...narration,
  ...sounds.map((s) => ({ file: s.file, at: s.at, rate: s.rate || 1, start: s.start, length: ((s.end || end) - s.start) / 1000 })),
  ...spoken.map((s) => ({ file: s.file, at: 0, rate: 1, start: s.start, length: 60 })),
].filter((c) => c.start >= t0 && c.length > 0.05);

// the sound is added up here, sample by sample: each clip from where the page started it, for as long as it ran
const RATE = 48000;
const track = new Float32Array(Math.ceil(total * RATE));
for (const c of clips) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', c.file, '-ss', c.at.toFixed(3), '-t', (c.length * c.rate).toFixed(3),
    '-af', `atempo=${c.rate}`, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1e8 });
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.length >> 2);
  const from = Math.round(((c.start - t0) / 1000) * RATE);
  for (let i = 0; i < pcm.length && from + i < track.length; i++) track[from + i] += pcm[i];
}

// stretches the recorder marked are left out of picture and sound alike
const spans = cuts.map(([a, b]) => [(a - t0) / 1000, (b - t0) / 1000]);
const parts = [];
let at = 0;
for (const [a, b] of spans) { parts.push(track.subarray(at, Math.round(a * RATE))); at = Math.round(b * RATE); }
parts.push(track.subarray(at));
const sound = path.join(dir, 'sound.f32');
fs.writeFileSync(sound, Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength))));

const out = spans.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join('+') || '0';
execFileSync('ffmpeg', ['-v', 'error', '-y',
  '-f', 'concat', '-safe', '0', '-i', behind, '-f', 'concat', '-safe', '0', '-i', screen,
  '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', sound,
  '-filter_complex', ['[0:v]fps=30[bg]', '[1:v]fps=30,scale=466:1004:force_original_aspect_ratio=decrease,pad=466:1004:(ow-iw)/2:(oh-ih)/2:white[ph]',
    `[bg][ph]overlay=198:38,trim=duration=${total.toFixed(3)},select='not(${out})',setpts=N/FRAME_RATE/TB,scale=in_range=auto:out_range=tv,format=yuv420p[v]`].join(';'),
  '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', film], { stdio: 'inherit' });
const kept = total - spans.reduce((sum, [a, b]) => sum + b - a, 0);
console.log(film, kept.toFixed(1), 's;', clips.length, 'sounds');
for (const n of narration) console.log('narration at', ((n.start - t0) / 1000).toFixed(1), 'for', n.seconds.toFixed(1));
