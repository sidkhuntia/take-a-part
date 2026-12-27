// Records the demo video's raw material from the running app: phone screen frames, every sound the
// page plays, and the caption showing at each moment. tools/demo/compose.mjs turns them into the film.
// The reader is a computer voice standing in for a slow reader, and the video says so.
//   BASE=https://takeapart.sidkhuntia.in node tools/demo/record.mjs <workdir>
import fs from 'node:fs';
import path from 'node:path';
import { BASE, open, say } from '../test/harness.mjs';
import { apiKey } from '../lib/sarvam.mjs';

const out = process.argv[2];
if (!out) throw new Error('usage: node tools/demo/record.mjs <workdir>');
fs.mkdirSync(path.join(out, 'frames'), { recursive: true });
fs.mkdirSync(path.join(out, 'audio'), { recursive: true });

const MINE = [241, 244, 246, 249, 252]; // Hamid's lines at the tongs stall
const story = JSON.parse(fs.readFileSync(new URL('../../public/data/idgah.json', import.meta.url)));

async function reader(n) {
  const file = path.join(out, `reader-${n}.mp3`);
  if (fs.existsSync(file)) return file;
  const text = story.lines.find((l) => l.n === n).text.replace(/^['‘"“]+|['’"”]+$/g, '');
  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': apiKey(), 'content-type': 'application/json' },
    body: JSON.stringify({ text, target_language_code: 'hi-IN', model: 'bulbul:v4-flash', speaker: 'rahul_hi_conversational', pace: 0.75, output_audio_codec: 'mp3' }),
  });
  if (!res.ok) throw new Error(`reader voice: ${res.status} ${await res.text()}`);
  fs.writeFileSync(file, Buffer.from((await res.json()).audios[0], 'base64'));
  return file;
}
for (const n of MINE) await reader(n);

const { browser, context, page, problems } = await open({ speed: 1, url: '/', args: ['--force-device-scale-factor=2'] }); // or the frames come out at half size

// every sound the page plays, with when it started and stopped; sent out at once, so a page change loses none
const sounds = new Map();
await context.exposeBinding('__heard', (_, e) => sounds.set(e.id, { ...sounds.get(e.id), ...e }));
await page.addInitScript(() => {
  const play = HTMLMediaElement.prototype.play;
  const pause = HTMLMediaElement.prototype.pause;
  const stop = (el) => { if (el.__id) window.__heard({ id: el.__id, end: Date.now() }); el.__id = null; window.__playing = Math.max(0, (window.__playing || 0) - (el.__on ? 1 : 0)); el.__on = false; };
  const data = async (url) => {
    const blob = await (await fetch(url)).blob();
    return new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result.split(',')[1]); r.readAsDataURL(blob); });
  };
  HTMLMediaElement.prototype.pause = function () { stop(this); return pause.call(this); };
  HTMLMediaElement.prototype.play = function () {
    stop(this);
    const id = (this.__id = `${Date.now()}-${Math.random()}`);
    const at = this.currentTime;
    this.addEventListener('playing', () => {
      if (this.__id !== id) return;
      this.__on = true; window.__playing = (window.__playing || 0) + 1;
      const src = this.currentSrc || this.src;
      window.__heard({ id, at, start: Date.now(), rate: this.playbackRate });
      data(src).then((d) => window.__heard({ id, data: d }));
    }, { once: true });
    this.addEventListener('ended', () => { if (this.__id === id) stop(this); }, { once: true });
    return play.call(this);
  };
});

const frames = [];
const captions = [];
const spoken = [];
const cdp = await context.newCDPSession(page);
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  const file = path.join('frames', `${String(frames.length).padStart(6, '0')}.jpg`);
  fs.writeFileSync(path.join(out, file), Buffer.from(data, 'base64'));
  frames.push({ file, t: metadata.timestamp * 1000 });
  cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});

const wait = (ms) => page.waitForTimeout(ms);
const caption = (title, text = '') => captions.push({ t: Date.now(), title, text });
const tap = async (selector) => {
  const el = page.locator(selector).first();
  await el.waitFor({ timeout: 30000 });
  let box = null; // the dock is redrawn as listening starts again, so look until it holds still
  for (let i = 0; !box && i < 20; i++) box = await el.scrollIntoViewIfNeeded().then(() => el.boundingBox()).catch(() => wait(250).then(() => null));
  await page.evaluate(([x, y]) => {
    const dot = document.createElement('div');
    dot.style.cssText = `position:fixed;left:${x - 22}px;top:${y - 22}px;width:44px;height:44px;border-radius:50%;background:rgba(20,22,28,.28);border:2px solid #fff;z-index:99999;pointer-events:none;transition:transform 220ms ease,opacity 220ms ease`;
    document.body.append(dot);
    setTimeout(() => { dot.style.transform = 'scale(1.5)'; dot.style.opacity = '0'; }, 260);
    setTimeout(() => dot.remove(), 600);
  }, [box.x + box.width / 2, box.y + box.height / 2]);
  await wait(300);
  await el.click();
};
/** Read the line the story is waiting on, in the stand-in voice. */
const read = async (n) => {
  await page.waitForSelector('[data-act="done"]', { timeout: 120000 });
  await wait(900);
  const file = await reader(n);
  spoken.push({ file, start: Date.now() });
  await say(page, file);
};
const turnOver = () => page.waitForSelector('[data-act="done"]', { state: 'detached', timeout: 30000 }).catch(() => tap('[data-act="done"]'));
const quiet = () => page.waitForFunction(() => !window.__playing, null, { timeout: 60000 }).catch(() => {});

await page.waitForSelector('a, button');
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 780, maxHeight: 1688 });
caption('You speak it. Now read it.', 'For people who speak a language but read its script slowly.');
await wait(3500);
caption('38 books, eleven languages', 'Public-domain stories, checked word for word against their source.');
await page.mouse.wheel(0, 500); await wait(1600); await page.mouse.wheel(0, -500); await wait(1200);

await page.goto(`${BASE}/?story=idgah`);
await page.waitForSelector('[data-act="start"]');
caption('Pick a part', 'Here: Hamid, the boy in Premchand’s Idgah. No sign-up.');
await wait(4000);
await tap('[data-act="start"]');
caption('The cast reads aloud', 'Each character has their own voice. Bulbul v4 Flash.');
await page.waitForSelector('[data-act="done"]', { timeout: 60000 });
await wait(1200);
caption('On your line, it waits', 'Read at your own pace. The words light up as Saaras hears them. The voice reading here is a computer stand-in.');
await wait(2500);
await read(MINE[0]);
await turnOver();

await page.waitForSelector('[data-act="done"]', { timeout: 120000 });
caption('Stuck on a word? Tap it', 'Hear it, see it in English letters, and get its meaning in this line.');
await wait(800);
await tap('.dock .w'); // the first word of the line
await wait(5000);
await tap('[data-sheet="close"]');
await wait(1500);
caption('Or ask what is happening', 'Gemma 4, on Sarvam’s Token Factory, explains the line in simple English.');
await tap('.dock .hint [data-ask]');
await wait(6000);
await tap('[data-sheet="close"]');
caption('It never grades you', 'Slow or imperfect reading is fine. Retry or skip if you want to.');
await read(MINE[1]);
await turnOver();
const cuts = []; // the middle lines go the same way, so the film leaves them out
const from = Date.now();
for (const n of MINE.slice(2, -1)) { await read(n); await turnOver(); }
await page.waitForSelector('[data-act="done"]', { timeout: 120000 });
cuts.push([from, Date.now()]);
await read(MINE.at(-1));
await turnOver();

caption('The scene ends', 'Skip to the end of the story’s scene.');
await tap('[data-act="end"]').catch(() => {});
await page.waitForSelector('[data-act="replay"]', { timeout: 180000 });
await wait(2500);
caption('Then it plays back as a radio play', 'The cast, with your recorded lines in it.');
await tap('[data-act="replay"]');
await wait(14000);
await tap('[data-act="stop"]');
await page.waitForSelector('[data-act="myvoice"]');
caption('Hear yourself read it fluently', 'With your permission, Sarvam clones your voice from your own recordings. Nothing is saved.');
await wait(1500);
await tap('[data-act="myvoice"]');
await wait(3500);
await tap('[data-voice="yes"]');
await tap('[data-voice="fluent"]').catch(() => {});
await wait(1500);
await quiet();
await wait(1500);
await tap('[data-sheet="close"]');

await page.goto(`${BASE}/`);
caption('Or bring your own', 'A photo of a page, a text or a book, or words you say yourself.');
await wait(4000);
caption('takeapart.sidkhuntia.in', 'Built on Sarvam: Bulbul, Saaras, Sarvam 105B, Gemma 4 on Token Factory, Voice Cloning, Document AI, Sarvam Prism and Dictate.');
await wait(4500);
await cdp.send('Page.stopScreencast');
const end = Date.now();

const heard = [...sounds.values()].filter((x) => x.start && x.data).map(({ data, ...x }, i) => {
  const file = path.join(out, 'audio', `${i}.bin`);
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  return { ...x, file };
});
fs.writeFileSync(path.join(out, 'events.json'), JSON.stringify({ frames, captions, spoken, sounds: heard, cuts, end }));
console.log('frames', frames.length, 'sounds', heard.length, 'problems', problems.slice(0, 5));
await browser.close();
