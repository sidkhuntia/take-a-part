// Puts the recording together: the phone screen beside the caption for that moment, with every sound
// at the time it was heard.
//   node tools/demo/compose.mjs <workdir> <out.mp4>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const [dir, film] = process.argv.slice(2);
const { frames, captions, spoken, sounds, end } = JSON.parse(fs.readFileSync(path.join(dir, 'events.json')));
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

const clips = [
  ...sounds.map((s) => ({ file: s.file, at: s.at, rate: s.rate || 1, start: s.start, length: ((s.end || end) - s.start) / 1000 })),
  ...spoken.map((s) => ({ file: s.file, at: 0, rate: 1, start: s.start, length: 60 })),
].filter((c) => c.start >= t0 && c.length > 0.05);
const chains = clips.map((c, i) => `[${i + 2}:a]atrim=start=${c.at.toFixed(3)}:duration=${(c.length * c.rate).toFixed(3)},asetpts=PTS-STARTPTS,atempo=${c.rate},aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(c.start - t0)}:all=1[a${i}]`);
const filter = [
  '[0:v]fps=30[bg]',
  '[1:v]fps=30,scale=466:1004:force_original_aspect_ratio=decrease,pad=466:1004:(ow-iw)/2:(oh-ih)/2:white[ph]',
  '[bg][ph]overlay=198:38,format=yuv420p[v]',
  ...chains,
  `${clips.map((_, i) => `[a${i}]`).join('')}amix=inputs=${clips.length}:normalize=0,apad[a]`,
].join(';');
execFileSync('ffmpeg', ['-v', 'error', '-y',
  '-f', 'concat', '-safe', '0', '-i', behind, '-f', 'concat', '-safe', '0', '-i', screen,
  ...clips.flatMap((c) => ['-i', c.file]),
  '-filter_complex', filter, '-map', '[v]', '-map', '[a]', '-t', total.toFixed(3),
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', film], { stdio: 'inherit' });
console.log(film, total.toFixed(1), 's;', clips.length, 'sounds');
